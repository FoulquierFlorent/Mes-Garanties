import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const sendFamilyInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const failed = { sent: false };
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || auth.user?.id !== userId || !auth.user.email_confirmed_at) return failed;
      // Owner-only RLS. Never take the address, link or content from the request.
      const { data: row, error } = await supabase
        .from("household_invitations")
        .select("id, household_id, email, token, expires_at")
        .eq("id", data.id)
        .eq("invited_by", userId)
        .eq("status", "pending")
        .is("last_sent_at", null)
        .maybeSingle();
      if (
        error ||
        !row ||
        !z.string().email().safeParse(row.email).success ||
        !z.string().uuid().safeParse(row.token).success
      )
        return failed;
      const { data: plan, error: planError } = await supabase.rpc("get_household_effective_plan", {
        _household_id: row.household_id,
      });
      if (planError || plan !== "famille" || !(Date.parse(row.expires_at) > Date.now()))
        return failed;
      const deadline = new Intl.DateTimeFormat("fr-FR", {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: "Europe/Paris",
      }).format(new Date(row.expires_at));
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      const result = await sendTemplateEmail("family-invitation", row.email, {
        templateData: { token: row.token, deadline },
        idempotencyKey: `family-invitation-${row.id}`,
      });
      return { sent: result.sent };
    } catch {
      return failed;
    }
  });
