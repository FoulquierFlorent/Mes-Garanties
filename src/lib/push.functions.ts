import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
const request = z
  .object({
    action: z.enum(["status", "enable", "disable", "test"]),
    user: z.string().uuid(),
    os: z.enum(["ios", "android"]),
    token: z
      .string()
      .min(32)
      .max(4096)
      .regex(/^[A-Za-z0-9:_-]+$/)
      .optional(),
  })
  .strict();
export const managePush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof request>) => request.parse(input))
  .handler(async ({ context, data }) => {
    const { configured, sendPush } = await import("./push-provider.server");
    const { canTestPush } = await import("./push-policy.server");
    const sid = z.string().uuid().parse(context.claims.session_id);
    const person = context.userId;
    if (person !== data.user) throw new Error("session_changed");
    const ready = canTestPush(person) && configured(data.os);
    const { pushDB } = await import("./push-db.server");
    if (data.action === "disable") {
      const { error } = await pushDB
        .from("push_devices")
        .delete()
        .eq("session_id", sid)
        .eq("user_id", person);
      if (error) throw new Error("push_disable_failed");
      return { ready, enabled: false };
    }
    if (!ready) return { ready: false, enabled: false };
    if (data.action === "test") {
      const { data: rows, error } = await pushDB.rpc("claim_push_test", {
        sid,
        person,
        os: data.os,
      });
      if (error) throw new Error("push_test_failed");
      const device = rows?.[0];
      if (!device) return { ready, enabled: true, testAccepted: false };
      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
      const result = await sendPush(device.platform, device.token, day, "test");
      if (result === "expired") {
        // Never delete a replacement registration that appeared during the send.
        const deleted = await pushDB
          .from("push_devices")
          .delete()
          .eq("session_id", sid)
          .eq("user_id", person)
          .eq("token", device.token)
          .eq("last_test_at", device.last_test_at!);
        if (deleted.error) throw new Error("push_test_failed");
        return { ready, enabled: false, testAccepted: false };
      }
      return { ready, enabled: true, testAccepted: true };
    }
    if (data.action === "enable") {
      if (!data.token || (data.os === "ios" && !/^[a-f0-9]{32,512}$/i.test(data.token)))
        throw new Error("invalid_token");
      const { data: ok, error } = await pushDB.rpc("set_push_device", {
        sid,
        person,
        os: data.os,
        device_token: data.token,
      });
      if (error || !ok) throw new Error("push_setup_failed");
      return { ready, enabled: true };
    }
    const { data: row, error } = await pushDB
      .from("push_devices")
      .select("session_id")
      .eq("session_id", sid)
      .eq("user_id", person)
      .eq("platform", data.os)
      .maybeSingle();
    if (error) throw new Error("push_unavailable");
    return { ready, enabled: !!row };
  });
