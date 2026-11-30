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

    const { verifyAppleSubscription, recordAppleSubscription } = await import("./apple-subscriptions.server");
    const checkedAt = new Date();
    const subscription = await verifyAppleSubscription(data.originalTransactionId, context.userId);
    if (!subscription) return null;

    const { canRecordStoreReviewPurchase } = await import("./store-review.server");
    if (subscription.environment === "Sandbox" && !canRecordStoreReviewPurchase(context.userId)) {
      return { persisted: false as const, active: subscription.active };
    }

    const plan = await recordAppleSubscription(subscription, household.id, context.userId, checkedAt);
    return { persisted: true as const, active: subscription.active, plan };
  });
