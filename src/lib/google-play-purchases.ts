import { Capacitor, registerPlugin } from "@capacitor/core";
import { checkGooglePlayPurchase, startGooglePlayPurchase } from "./google-play-subscriptions.functions";
import { purchaseContext } from "./purchase-context";

type PlayOffer = { productId: string; basePlanId: string; displayPrice: string };
const store = registerPlugin<{
  getProducts(): Promise<{ products: PlayOffer[] }>;
  getPurchases(): Promise<{ purchaseTokens: string[] }>;
  purchase(input: { productId: string; basePlanId: string; accountReference: string }): Promise<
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
  if (!productId || !basePlanId) throw new Error("google_play_invalid_offer");
  const { session, householdId } = await purchaseContext();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const start = await startGooglePlayPurchase({ data: { householdId }, headers });
  if (start.status === "already_subscribed") return start.status;
  const { accountReference } = start;
  const result = await store.purchase({ productId, basePlanId, accountReference });
  if (result.status !== "purchased") return result.status;

  return checkGooglePlayPurchase({ data: { householdId, purchaseToken: result.purchaseToken }, headers });
}

export async function syncGooglePlayPurchases() {
  const { session, householdId } = await purchaseContext();
  const headers = { Authorization: `Bearer ${session.access_token}` };
  const { purchaseTokens } = await store.getPurchases();
  const outcomes = await Promise.all(purchaseTokens.map((purchaseToken) =>
    checkGooglePlayPurchase({ data: { householdId, purchaseToken }, headers })
  ));
  if (outcomes.includes("active")) return "active";
  if (outcomes.includes("sandbox")) return "sandbox";
  return "unconfirmed";
}
