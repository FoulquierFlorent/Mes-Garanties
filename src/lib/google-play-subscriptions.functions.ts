import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const householdId = z.string().uuid();
type AuthenticatedClient = typeof import("@/integrations/supabase/client").supabase;

async function requireOwner(client: AuthenticatedClient, id: string, userId: string) {
  if (process.env["GOOGLE_PLAY_PURCHASES_ENABLED"] !== "true") throw new Error("google_play_disabled");
  const { data, error } = await client.from("household_members")
    .select("household_id, households!inner(created_by)")
    .eq("user_id", userId).eq("household_id", id).eq("households.created_by", userId).maybeSingle();
  if (error || !data) throw new Error("google_play_household_owner_required");
}

export const startGooglePlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ householdId }))
  .handler(async ({ context, data }) => {
    await requireOwner(context.supabase, data.householdId, context.userId);
    const { data: plan, error } = await context.supabase.rpc("get_household_effective_plan", {
      _household_id: data.householdId,
    });
    if (error || !plan) throw new Error("google_play_subscription_check_failed");
    if (plan !== "gratuit") return { status: "already_subscribed" as const };
    const { googlePlayAccountReference } = await import("./google-play-subscriptions.server");
    const accountReference = await googlePlayAccountReference(context.userId, data.householdId);
    return { status: "ready" as const, accountReference };
  });

export const checkGooglePlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ householdId, purchaseToken: z.string().regex(/^[a-zA-Z0-9_.~-]{1,2048}$/) }))
  .handler(async ({ context, data }) => {
    await requireOwner(context.supabase, data.householdId, context.userId);
    const { verifyGooglePlaySubscription, recordGooglePlaySubscription, acknowledgeGooglePlaySubscription } =
      await import("./google-play-subscriptions.server");
    const checkedAt = new Date().toISOString();
    const purchase = await verifyGooglePlaySubscription(data.purchaseToken, context.userId, data.householdId);
    if (!purchase) return "unconfirmed" as const;
    if (purchase.isTest) {
      if (purchase.state === "SUBSCRIPTION_STATE_PENDING") return "pending" as const;
      const { canRecordStoreReviewPurchase } = await import("./store-review.server");
      if (canRecordStoreReviewPurchase(context.userId)) {
        const active = await recordGooglePlaySubscription(data.purchaseToken, purchase, context.userId, data.householdId, checkedAt);
        if (active && !purchase.acknowledged) await acknowledgeGooglePlaySubscription(data.purchaseToken, purchase.plan);
        return active ? "active" as const : "unconfirmed" as const;
      }
      if (purchase.state !== "SUBSCRIPTION_STATE_ACTIVE") return "unconfirmed" as const;
      if (!purchase.acknowledged) await acknowledgeGooglePlaySubscription(data.purchaseToken, purchase.plan);
      return "sandbox" as const;
    }

    await recordGooglePlaySubscription(data.purchaseToken, purchase, context.userId, data.householdId, checkedAt);
    if (purchase.active && !purchase.acknowledged) {
      await acknowledgeGooglePlaySubscription(data.purchaseToken, purchase.plan);
    }
    return purchase.active ? "active" as const : "unconfirmed" as const;
  });
