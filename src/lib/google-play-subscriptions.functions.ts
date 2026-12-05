import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callStoreRpc, fromStoreTable } from "./store-db";

const householdId = z.string().uuid();
const purchaseToken = z.string().regex(/^[a-zA-Z0-9_.~-]{1,2048}$/);
type AuthenticatedClient = typeof import("@/integrations/supabase/client").supabase;

async function requireOwner(client: AuthenticatedClient, id: string, userId: string) {
  if (process.env["GOOGLE_PLAY_PURCHASES_ENABLED"] !== "true") throw new Error("google_play_disabled");
  const { assertGooglePlayStagingTester } = await import("./google-play-subscriptions.server");
  assertGooglePlayStagingTester(userId);
  const { data, error } = await client.from("household_members")
    .select("household_id, households!inner(created_by)")
    .eq("user_id", userId).eq("household_id", id).eq("households.created_by", userId).maybeSingle();
  if (error || !data) throw new Error("google_play_household_owner_required");
}

export const startGooglePlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    householdId,
    productId: z.enum(["solo", "famille", "titane"]),
    basePlanId: z.enum(["monthly", "yearly"]),
    oldPurchaseToken: purchaseToken.optional(),
  }))
  .handler(async ({ context, data }) => {
    await requireOwner(context.supabase, data.householdId, context.userId);
    const { data: allowed, error: eligibilityError } = await callStoreRpc(context.supabase, "can_start_store_purchase", {
      _household_id: data.householdId,
      _store: "google",
      _replacing: Boolean(data.oldPurchaseToken),
    });
    if (eligibilityError) throw new Error("google_play_subscription_check_failed");
    if (!allowed) return { status: "already_subscribed" as const };
    const { data: plan, error } = await callStoreRpc(context.supabase, "get_household_effective_plan", {
      _household_id: data.householdId,
    });
    if (error || !plan) throw new Error("google_play_subscription_check_failed");
    const { googlePlayAccountReference, googlePlayTokenHash, verifyGooglePlaySubscription, canReplaceGooglePlaySubscription } =
      await import("./google-play-subscriptions.server");
    let oldProductId: string | undefined;
    if (data.oldPurchaseToken) {
      const current = await verifyGooglePlaySubscription(data.oldPurchaseToken, context.userId, data.householdId);
      if (!current || !canReplaceGooglePlaySubscription(current, plan, context.userId)) {
        return { status: "already_subscribed" as const };
      }
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: entitlement, error: entitlementError } = await fromStoreTable(supabaseAdmin, "google_play_household_entitlements")
        .select("token_hash")
        .eq("token_hash", await googlePlayTokenHash(data.oldPurchaseToken))
        .eq("household_id", data.householdId).eq("purchaser_id", context.userId)
        .eq("active", true).eq("superseded", false).maybeSingle();
      if (entitlementError) throw new Error("google_play_subscription_check_failed");
      if (!entitlement) return { status: "already_subscribed" as const };
      if (current.plan === data.productId && current.period === data.basePlanId) {
        return { status: "unchanged" as const };
      }
      oldProductId = current.plan;
    } else if (plan !== "gratuit") {
      return { status: "already_subscribed" as const };
    }
    const accountReference = await googlePlayAccountReference(context.userId, data.householdId);
    const { data: reservationId, error: reservationError } = await callStoreRpc(context.supabase, "reserve_store_checkout", {
      _household_id: data.householdId,
      _store: "google",
      _replacing: Boolean(oldProductId),
      _product: `${data.productId}.${data.basePlanId}`,
    });
    if (reservationError) throw new Error("google_play_subscription_check_failed");
    return reservationId
      ? { status: "ready" as const, accountReference, oldProductId, reservationId }
      : { status: "checkout_blocked" as const };

  });

export const checkGooglePlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ householdId, purchaseToken, oldPurchaseToken: purchaseToken.optional() }))
  .handler(async ({ context, data }) => {
    await requireOwner(context.supabase, data.householdId, context.userId);
    const { verifyGooglePlaySubscription, recordGooglePlaySubscription, acknowledgeGooglePlaySubscription } =
      await import("./google-play-subscriptions.server");
    const checkedAt = new Date().toISOString();
    const purchase = await verifyGooglePlaySubscription(data.purchaseToken, context.userId, data.householdId);
    if (!purchase) return "unconfirmed" as const;
    if (data.oldPurchaseToken && (data.purchaseToken === data.oldPurchaseToken ||
        purchase.linkedPurchaseToken !== data.oldPurchaseToken)) return "unconfirmed" as const;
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
