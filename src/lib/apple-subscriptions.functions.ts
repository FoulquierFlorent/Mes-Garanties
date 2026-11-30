import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const subscriptionInput = z.object({
  householdId: z.string().uuid(),
  originalTransactionId: z.string().regex(/^\d{1,32}$/),
});

export const checkAppleSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(subscriptionInput)
  .handler(async ({ context, data }) => {
    const { data: household, error: householdError } = await context.supabase.from("households")
      .select("id").eq("id", data.householdId).eq("created_by", context.userId).maybeSingle();
    if (householdError || !household) throw new Error("apple_household_owner_required");

    const { verifyAppleSubscription } = await import("./apple-subscriptions.server");
    const checkedAt = new Date();
    const subscription = await verifyAppleSubscription(data.originalTransactionId, context.userId);
    if (!subscription) return null;

    if (subscription.environment === "Sandbox") {
      return { persisted: false as const, active: subscription.active };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: plan, error } = await supabaseAdmin.rpc("record_apple_household_entitlement", {
      _household_id: household.id,
      _purchaser_id: context.userId,
      _original_transaction_id: subscription.originalTransactionId,
      _plan: subscription.plan,
      _active: subscription.active,
      _expires_at: new Date(subscription.expiresAt).toISOString(),
      _signed_at: new Date(subscription.signedAt).toISOString(),
      _checked_at: checkedAt.toISOString(),
    });
    if (error) throw new Error("apple_household_entitlement_not_saved");
    return { persisted: true as const, active: subscription.active, plan };
  });
