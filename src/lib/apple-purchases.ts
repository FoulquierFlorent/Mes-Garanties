import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import { checkAppleSubscription } from "./apple-subscriptions.functions";
import type { PlanId } from "./plans";

type StoreKitProduct = { id: string; displayPrice: string };
type PurchaseResult =
  | { status: "pending" | "cancelled" }
  | { status: "verified"; originalTransactionId: string };

const store = registerPlugin<{
  getProducts(): Promise<{ products: StoreKitProduct[] }>;
  purchase(input: { productId: string; appAccountToken: string }): Promise<PurchaseResult>;
  restorePurchases(): Promise<{ originalTransactionIds: string[] }>;
  getTransactions(): Promise<{ originalTransactionIds: string[] }>;
  finishTransactions(input: { originalTransactionId: string }): Promise<void>;
}>("MesGarantiesStoreKit");

export function hasApplePurchases() {
  return import.meta.env["VITE_ENABLE_APPLE_PURCHASES"] === "true" &&
    Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("MesGarantiesStoreKit");
}

export function appleProductId(plan: Exclude<PlanId, "gratuit">, period: "monthly" | "yearly") {
  return `com.mesgaranties.app.${plan}.${period}`;
}

export const listAppleProducts = () => store.getProducts();

async function purchaseContext() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Connectez-vous pour gérer vos achats.");
  const { data: membership, error: membershipError } = await supabase.from("household_members")
    .select("household_id, households!inner(created_by)")
    .eq("user_id", session.user.id)
    .eq("households.created_by", session.user.id)
    .limit(2);
  if (membershipError) throw new Error("Impossible de vérifier votre foyer. Réessayez.");
  if (membership.length !== 1) throw new Error("Il faut être propriétaire d’un seul foyer pour gérer ses achats.");
  const household = membership[0];
  if (!household) throw new Error("Aucun foyer trouvé.");
  return { session, householdId: household.household_id };
}

async function confirmTransaction(context: Awaited<ReturnType<typeof purchaseContext>>, id: string) {
  const result = await checkAppleSubscription({
    data: { householdId: context.householdId, originalTransactionId: id },
    headers: { Authorization: `Bearer ${context.session.access_token}` },
  });
  if (result?.persisted || (result?.active && !result.persisted)) {
    await store.finishTransactions({ originalTransactionId: id });
  }
  return result;
}

export async function buyAppleProduct(productId: string) {
  const context = await purchaseContext();
  const result = await store.purchase({ productId, appAccountToken: context.session.user.id });
  if (result.status !== "verified") return result.status;
  const confirmed = await confirmTransaction(context, result.originalTransactionId);
  if (confirmed?.active) return confirmed.persisted ? "active" : "sandbox";
  return "unconfirmed";
}

export async function syncApplePurchases(restore: boolean) {
  const context = await purchaseContext();
  const { originalTransactionIds } = restore ? await store.restorePurchases() : await store.getTransactions();
  const checks = await Promise.all(originalTransactionIds.map((id) => confirmTransaction(context, id)));
  if (checks.some((result) => result?.active && result.persisted)) return "active";
  if (checks.some((result) => result?.active)) return "sandbox";
  return "unconfirmed";
}
