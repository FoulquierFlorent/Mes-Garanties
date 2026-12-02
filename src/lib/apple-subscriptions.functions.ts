import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callStoreRpc } from "./store-db";

const subscriptionInput = z.object({
  householdId: z.string().uuid(),
  reservationId: z.string().uuid().optional(),
  originalTransactionId: z.string().regex(/^\d{1,32}$/),
});

export const startApplePurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(subscriptionInput.pick({ householdId: true }).extend({
    productId: z.string().regex(/^com\.mesgaranties\.app\.(solo|famille|titane)\.(monthly|yearly)$/),
  }))
  .handler(async ({ context, data }) => {
    const { checkAppleStoreConfiguration } = await import("./apple-subscriptions.server");
    await checkAppleStoreConfiguration();
    const { data: reservationId, error } = await callStoreRpc(context.supabase, "reserve_store_checkout", {
      _household_id: data.householdId,
      _store: "apple",
      _replacing: false,
      _product: data.productId.slice("com.mesgaranties.app.".length),
    });
    if (error) throw new Error("apple_subscription_check_failed");
    return reservationId ? { status: "ready" as const, reservationId } : { status: "checkout_blocked" as const };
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

    const plan = await recordAppleSubscription(subscription, household.id, context.userId, checkedAt, data.reservationId);
    return { persisted: true as const, active: subscription.active, plan };
  });
