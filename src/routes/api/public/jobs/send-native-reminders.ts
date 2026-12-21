import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { collectPages } from "@/lib/push-pages";
import { dueUsers } from "@/lib/push-due";
export const Route = createFileRoute("/api/public/jobs/send-native-reminders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        try {
          const { configured, sendPush } = await import("@/lib/push-provider.server");
          const { allowsTestCron, canTestPush } = await import("@/lib/push-policy.server");
          if (!allowsTestCron()) return Response.json({ disabled: true }, { status: 503 });
          if (!configured("ios") && !configured("android"))
            return Response.json({ disabled: true }, { status: 503 });
          const { pushDB: db } = await import("@/lib/push-db.server");
          const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
            new Date(),
          );
          const devices = await collectPages(
            (o, n) =>
              db
                .from("push_devices")
                .select("session_id,user_id,platform")
                .order("session_id")
                .range(o, o + n - 1),
            (d) => d.session_id,
          );
          if (!devices.length) return Response.json({ sent: 0 });
          const [items, members] = await Promise.all([
            collectPages(
              (o, n) =>
                db
                  .from("items")
                  .select(
                    "id,user_id,household_id,purchase_date,warranty_months,store_warranty_years,brand_warranty_years,constructor_warranty_years,extension_warranty_years,repair_warranty_years,warranty_details,repairs,alerts",
                  )
                  .order("id")
                  .range(o, o + n - 1),
              (i) => i.id,
            ),
            collectPages(
              (o, n) =>
                db
                  .from("household_members")
                  .select("user_id,household_id")
                  .order("household_id")
                  .order("user_id")
                  .range(o, o + n - 1),
              (m) => m.household_id + "/" + m.user_id,
            ),
          ]);
          const users = dueUsers(items, members, today);
          let sent = 0,
            failed = 0,
            expired = 0;
          for (const d of devices) {
            if (!canTestPush(d.user_id) || !users.has(d.user_id) || !configured(d.platform))
              continue;
            try {
              const { data, error } = await db.rpc("claim_push_device", {
                sid: d.session_id,
                person: d.user_id,
                day_key: today,
              });
              if (error) throw error;
              const device = data?.[0];
              if (!device?.lease) continue;
              const result = await sendPush(device.platform, device.token, today);
              const table = db.from("push_devices");
              const finish =
                result === "expired"
                  ? table.delete()
                  : table.update({ last_day: today, lease: null, lease_until: null });
              const ack = await finish
                .eq("session_id", d.session_id)
                .eq("lease", device.lease)
                .select("session_id")
                .single();
              if (ack.error) throw ack.error;
              if (result === "sent") sent++;
              else expired++;
            } catch {
              failed++;
            }
          }
          return Response.json({ sent, failed, expired }, { status: failed ? 503 : 200 });
        } catch {
          return Response.json({ error: "push_job_failed" }, { status: 503 });
        }
      },
    },
  },
});
