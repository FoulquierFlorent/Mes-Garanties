import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DELETE_CONFIRMATION_WORD, planAccountDeletion } from "@/lib/account-deletion";

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { confirmation: string; appleRefreshToken?: string }) => ({
    confirmation: String(input?.confirmation ?? ""),
    appleRefreshToken: typeof input?.appleRefreshToken === "string" &&
      input.appleRefreshToken.length <= 4096 ? input.appleRefreshToken : undefined,
  }))
  .handler(async ({ context, data }) => {
    if (data.confirmation.trim().toUpperCase() !== DELETE_CONFIRMATION_WORD) {
      return { deleted: false, error: `Tapez ${DELETE_CONFIRMATION_WORD} pour confirmer.` };
    }
    const userId = context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      const account = await supabaseAdmin.auth.admin.getUserById(userId);
      if (account.error || account.data.user?.id !== userId) throw new Error("account_not_verified");
      const { revokeAppleSignIn } = await import("./apple-sign-in-revocation.server");
      const revocation = await revokeAppleSignIn(account.data.user, data.appleRefreshToken);

      const { data: memberships, error: mErr } = await supabaseAdmin.from("household_members").select("household_id").eq("user_id", userId);
      if (mErr) throw mErr;
      const householdIds = (memberships ?? []).map((m) => m.household_id);
      const shared = new Set<string>();
      if (householdIds.length) {
        const { data: others, error } = await supabaseAdmin.from("household_members").select("household_id").in("household_id", householdIds).neq("user_id", userId);
        if (error) throw error;
        for (const o of others ?? []) shared.add(o.household_id);
      }
      const { data: items, error: iErr } = await supabaseAdmin.from("items").select("id,user_id,household_id").eq("user_id", userId);
      if (iErr) throw iErr;
      const empty = householdIds.filter((h) => !shared.has(h));
      const plan = planAccountDeletion(userId, items ?? [], new Set(empty));

      for (const id of plan.deleteItemIds) {
        for (const bucket of ["receipts", "item-photos"]) {
          const storage = supabaseAdmin.storage.from(bucket);
          while (true) {
            const { data: files, error: listError } = await storage.list(id, { limit: 100 });
            if (listError) throw listError;
            const paths = (files ?? []).map((f) => `${id}/${f.name}`);
            if (!paths.length) break;
            const { data: removed, error: removeError } = await storage.remove(paths);
            if (removeError) throw removeError;
            if (!removed?.length) throw new Error("storage_cleanup_incomplete");
          }
        }
      }
      if (plan.deleteItemIds.length) {
        const { error } = await supabaseAdmin.from("items").delete().in("id", plan.deleteItemIds);
        if (error) throw error;
      }
      const { error: profileError } = await supabaseAdmin.from("member_profiles").delete().eq("user_id", userId);
      if (profileError) throw profileError;
      const { error: membershipError } = await supabaseAdmin.from("household_members").delete().eq("user_id", userId);
      if (membershipError) throw membershipError;
      if (empty.length) {
        const { error: invitationError } = await supabaseAdmin.from("household_invitations").delete().in("household_id", empty);
        if (invitationError) throw invitationError;
        const { error: householdError } = await supabaseAdmin.from("households").delete().in("id", empty);
        if (householdError) throw householdError;
      }
      const { error: authErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (authErr) throw authErr;
      return { deleted: true, error: null, keptSharedCount: plan.keptSharedCount, appleManualRevocation: revocation === "manual" };
    } catch (e) {
      console.error("delete account failed", e instanceof Error ? e.name : "cleanup_error");
      return { deleted: false, error: "La suppression n’a pas pu aboutir. Réessayez plus tard." };
    }
  });
