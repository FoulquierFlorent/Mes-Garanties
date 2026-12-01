import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function finishStoreCheckout(
  householdId: string,
  purchaserId: string,
  store: "apple" | "google",
  reservationId: string,
) {
  const { error } = await supabaseAdmin.rpc("finish_store_checkout", {
    _household_id: householdId,
    _purchaser_id: purchaserId,
    _store: store,
    _reservation_id: reservationId,
  });
  if (error) throw new Error("store_checkout_release_failed");
}

export async function reconcileStoreCheckout(
  householdId: string,
  purchaserId: string,
  store: "apple" | "google",
  product: string,
) {
  const { error } = await supabaseAdmin.rpc("reconcile_store_checkout", {
    _household_id: householdId,
    _purchaser_id: purchaserId,
    _store: store,
    _product: product,
  });
  if (error) console.error("Could not reconcile a verified store checkout", error.code);
}
