import { Capacitor, registerPlugin } from "@capacitor/core";
import { purchaseContext } from "./purchase-context";
import { checkAppleSubscription, startApplePurchase } from "./apple-subscriptions.functions";
import { cancelStoreCheckout } from "./store-checkout.functions";
import type { PlanId } from "./plans";

type StoreKitProduct = { id: string; displayPrice: string };
type PurchaseResult =
  { status: "pending" | "cancelled" } | { status: "verified"; originalTransactionId: string };

const store = registerPlugin<{
  getProducts(): Promise<{ products: StoreKitProduct[] }>;
  purchase(input: { productId: string; appAccountToken: string }): Promise<PurchaseResult>;
  restorePurchases(): Promise<{ originalTransactionIds: string[] }>;
  getTransactions(): Promise<{ originalTransactionIds: string[] }>;
  finishTransactions(input: { originalTransactionId: string }): Promise<void>;
}>("MesGarantiesStoreKit");

function hasStoreKit() {
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("MesGarantiesStoreKit");
}

export function hasApplePurchases() {
  return import.meta.env["VITE_ENABLE_APPLE_PURCHASES"] === "true" && hasStoreKit();
}

export function hasAppleRestore() {
  return (
    hasApplePurchases() ||
    (import.meta.env["VITE_ENABLE_APPLE_RESTORE"] === "true" && hasStoreKit())
  );
}

export function appleProductId(plan: Exclude<PlanId, "gratuit">, period: "monthly" | "yearly") {
  return `com.mesgaranties.app.${plan}.${period}`;
}

export const listAppleProducts = () => store.getProducts();

async function confirmTransaction(
  context: Awaited<ReturnType<typeof purchaseContext>>,
  id: string,
  reservationId?: string,
) {
  const result = await checkAppleSubscription({
    data: {
      householdId: context.householdId,
      originalTransactionId: id,
      ...(reservationId ? { reservationId } : {}),
    },
    headers: { Authorization: `Bearer ${context.session.access_token}` },
  });
  if (result?.persisted || (result?.active && !result.persisted)) {
    try {
      await store.finishTransactions({ originalTransactionId: id });
    } catch {
      console.warn("StoreKit transaction finalization pending");
    }
  }
  return result;
}

export async function buyAppleProduct(productId: string) {
  if (!hasApplePurchases()) throw new Error("apple_store_checkout_disabled");
  const context = await purchaseContext();
  // StoreKit can still hold an active purchase that the backend has not recorded.
  // Verify it before creating another reservation or opening the Apple purchase sheet.
  const existing = await syncStoreKitTransactions(context, false);
  if (existing === "active" || existing === "sandbox") return existing;

  const start = await startApplePurchase({
    data: { householdId: context.householdId, productId },
    headers: { Authorization: `Bearer ${context.session.access_token}` },
  });
  if (start.status !== "ready") return start.status;
  const result = await store.purchase({ productId, appAccountToken: context.session.user.id });
  if (result.status === "cancelled") {
    await cancelStoreCheckout({
      data: {
        householdId: context.householdId,
        store: "apple",
        reservationId: start.reservationId,
      },
      headers: { Authorization: `Bearer ${context.session.access_token}` },
    });
  }
  if (result.status !== "verified") return result.status;
  const confirmed = await confirmTransaction(
    context,
    result.originalTransactionId,
    start.reservationId,
  );
  if (confirmed?.active) return confirmed.persisted ? "active" : "sandbox";
  return "unconfirmed";
}

export async function syncApplePurchases(restore: boolean) {
  return syncStoreKitTransactions(await purchaseContext(), restore);
}

async function syncStoreKitTransactions(
  context: Awaited<ReturnType<typeof purchaseContext>>,
  restore: boolean,
) {
  const { originalTransactionIds } = restore
    ? await store.restorePurchases()
    : await store.getTransactions();
  const outcomes = await Promise.allSettled(
    [...new Set(originalTransactionIds)].map((id) => confirmTransaction(context, id)),
  );
  const checks = outcomes.flatMap((outcome) =>
    outcome.status === "fulfilled" ? [outcome.value] : [],
  );
  if (checks.some((result) => result?.active && result.persisted)) return "active";
  if (checks.some((result) => result?.active)) return "sandbox";
  if (outcomes.some((outcome) => outcome.status === "rejected"))
    throw new Error("apple_sync_incomplete");
  return "unconfirmed";
}
