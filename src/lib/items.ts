import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callStoreRpc } from "@/lib/store-db";
import type { Tables } from "@/integrations/supabase/types";

export type Item = Tables<"items">;

export const itemsQuery = queryOptions({
  queryKey: ["items"],
  queryFn: async () => {
    const { data, error } = await supabase.from("items").select("*").order("purchase_date", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
export const fmt = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export const formatPrice = (p: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(p);

export { CATEGORIES, CATEGORY_TYPES } from "@/lib/item-categories";

export const householdQuery = queryOptions({
  queryKey: ["household"],
  queryFn: async () => {
    const { data: m, error } = await supabase.from("household_members").select("household_id, households(id, name, created_by, invite_code, plan)").limit(1).maybeSingle();
    if (error) throw error;
    if (!m) return null;
    const [{ data: members, error: membersError }, { data: effectivePlan, error: planError }] = await Promise.all([
      supabase.from("household_members").select("user_id, email, display_name, color").eq("household_id", m.household_id),
      callStoreRpc(supabase, "get_household_effective_plan", { _household_id: m.household_id }),
    ]);
    if (membersError) throw membersError;
    if (planError && planError.code !== "PGRST202") throw planError;
    const household = m.households;
    return { ...household, plan: effectivePlan ?? household.plan, members: members ?? [] };
  },
});

// Under row-level security a rejected DELETE may succeed with zero rows.
export async function removeHouseholdMembership(householdId: string, userId: string) {
  const { data, error } = await supabase.from("household_members")
    .delete()
    .eq("household_id", householdId)
    .eq("user_id", userId)
    .select("user_id")
    .maybeSingle();
  if (error || data?.user_id !== userId) throw new Error("membership_removal_unconfirmed");
}

export const RETURN_LABELS: Record<string, string> = {
  none: "Aucun retour",
  preparing: "En préparation",
  sent: "Envoyé",
  repair: "En réparation",
  replaced: "Remplacé",
  refunded: "Remboursé",
  refused: "Refusé",
};
