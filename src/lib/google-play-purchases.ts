import { Capacitor, registerPlugin } from "@capacitor/core";
import { checkGooglePlayPurchase, startGooglePlayPurchase } from "./google-play-subscriptions.functions";
import { cancelStoreCheckout } from "./store-checkout.functions";
import { purchaseContext } from "./purchase-context";

type PlayOffer = { productId: string; basePlanId: string; displayPrice: string };
const store = registerPlugin<{
  getProducts(): Promise<{ products: PlayOffer[] }>;
  getPurchases(): Promise<{ purchaseTokens: string[] }>;
  purchase(input: {
    productId: string;
    basePlanId: string;
    accountReference: string;
    replacement?: { purchaseToken: string; productId: string };
  }): Promise<
    { status: "purchased"; purchaseToken: string } | { status: "pending" | "cancelled" | "already_subscribed" }
  >;
}>("MesGarantiesPlayBilling");

export function hasGooglePlayPurchases() {
  return import.meta.env["VITE_ENABLE_GOOGLE_PLAY_PURCHASES"] === "true" &&
    Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("MesGarantiesPlayBilling");
}

export async function listGooglePlayProducts() {
  const { products } = await store.getProducts();
  return { products: products.map((offer) => ({
    id: `${offer.productId}.${offer.basePlanId}`, displayPrice: offer.displayPrice,
  })) };
}

export async function buyGooglePlayProduct(offerId: string) {
  const [productId, basePlanId] = offerId.split(".");
  if ((productId !== "solo" && productId !== "famille" && productId !== "titane") ||
      (basePlanId !== "monthly" && basePlanId !== "yearly") ||
      offerId !== `${productId}.${basePlanId}`) throw new Error("google_play_invalid_offer");
  const { session, householdId } = await purchaseContext();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const { purchaseTokens } = await store.getPurchases();
  if (purchaseTokens.length > 1) return "already_subscribed" as const;
  const [oldPurchaseToken] = purchaseTokens;
  const start = await startGooglePlayPurchase({
    data: { householdId, productId, basePlanId, ...(oldPurchaseToken ? { oldPurchaseToken } : {}) },
    headers,
  });
  if (start.status !== "ready") return start.status;
  const { accountReference, oldProductId, reservationId } = start;
  if (Boolean(oldPurchaseToken) !== Boolean(oldProductId)) {
    await cancelStoreCheckout({ data: { householdId, store: "google", reservationId }, headers });
    return "already_subscribed" as const;
  }
  const replacement = oldPurchaseToken && oldProductId ? { purchaseToken: oldPurchaseToken, productId: oldProductId } : undefined;
  const result = await store.purchase({ productId, basePlanId, accountReference, ...(replacement && { replacement }) });
  if (result.status === "cancelled") {
    await cancelStoreCheckout({ data: { householdId, store: "google", reservationId }, headers });
  }
  if (result.status !== "purchased") return result.status;

  return checkGooglePlayPurchase({
    data: { householdId, purchaseToken: result.purchaseToken, ...(oldPurchaseToken ? { oldPurchaseToken } : {}) },
    headers,
  });
}

export async function syncGooglePlayPurchases() {
  const { session, householdId } = await purchaseContext();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const { purchaseTokens } = await store.getPurchases();
  const results = await Promise.allSettled([...new Set(purchaseTokens)].map((purchaseToken) =>
    checkGooglePlayPurchase({ data: { householdId, purchaseToken }, headers })
  ));
  const outcomes = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (outcomes.includes("active")) return "active";
  if (outcomes.includes("sandbox")) return "sandbox";
  if (results.some((result) => result.status === "rejected")) throw new Error("google_sync_incomplete");
  return "unconfirmed";
}
