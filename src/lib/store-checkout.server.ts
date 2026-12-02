import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { callStoreRpc } from "./store-db";

export async function finishStoreCheckout(
  householdId: string,
  purchaserId: string,
  store: "apple" | "google",
  reservationId: string,
) {
  const { error } = await callStoreRpc(supabaseAdmin, "finish_store_checkout", {
    _household_id: householdId,
    _purchaser_id: purchaserId,
    _store: store,
    _reservation_id: reservationId,
  });
  if (error) throw new Error("store_checkout_release_failed");
}

export async function reconcileStoreCheckout(confirmation: {
  householdId: string;
  purchaserId: string;
  store: "apple" | "google";
  product: string;
  transactionKey: string;
  purchasedAt: number;
  terminal: boolean;
  reservationId?: string;
}) {
  if (!Number.isFinite(confirmation.purchasedAt)) return;
  const { error } = await callStoreRpc(supabaseAdmin, "resolve_verified_store_checkout", {
    _household_id: confirmation.householdId,
    _purchaser_id: confirmation.purchaserId,
    _store: confirmation.store,
    _product: confirmation.product,
    _transaction_key: confirmation.transactionKey,
    _purchased_at: new Date(confirmation.purchasedAt).toISOString(),
    _terminal: confirmation.terminal,
    ...(confirmation.reservationId && { _reservation_id: confirmation.reservationId }),
  });
  if (error) console.error("Could not reconcile a verified store checkout", error.code);
}
