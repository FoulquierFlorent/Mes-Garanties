import { chosenHousehold } from "./household-scope";
import { supabase } from "@/integrations/supabase/client";
import { callStoreRpcSingle } from "./store-db";

export async function purchaseContext(requireActive = false) {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Connectez-vous pour gérer vos achats.");
  const { data: membership, error: membershipError } = await supabase
    .from("household_members")
    .select("household_id, households!inner(created_by)")
    .eq("user_id", session.user.id)
    .eq("households.created_by", session.user.id)
    .limit(2);
  if (membershipError) throw new Error("Impossible de vérifier votre foyer. Réessayez.");
  if (membership.length !== 1)
    throw new Error("Il faut être propriétaire d’un seul foyer pour gérer ses achats.");
  const household = membership[0];
  if (!household) throw new Error("Aucun foyer trouvé.");
  if (requireActive) {
    const { data: rows, error: scopeError } = await supabase
      .from("household_members")
      .select("household_id")
      .eq("user_id", session.user.id);
    if (
      scopeError ||
      chosenHousehold(
        session.user.id,
        rows.map((row) => ({ id: row.household_id })),
      ) !== household.household_id
    )
      throw new Error(
        "Choisissez le foyer dont vous êtes propriétaire dans la rubrique Foyer avant de vous abonner.",
      );
  }
  return { session, householdId: household.household_id };
}

export async function readStoreCheckoutState() {
  const { householdId } = await purchaseContext();
  const { data, error } = await callStoreRpcSingle(supabase, "get_store_checkout_state", {
    _household_id: householdId,
  });
  if (error) throw new Error("Impossible de vérifier l’état des achats.");
  return data;
}
