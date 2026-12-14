import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callStoreRpc } from "@/lib/store-db";
import type { Tables } from "@/integrations/supabase/types";
import { isItemRemoved } from "@/lib/item-removal";

// Optional fields allow the old schema to stay readable until the candidate
// migration is explicitly installed. The removal action then remains disabled.
export type Item = Tables<"items"> & { removed_at?: string | null; removal_revision?: number };

const itemQueryDefinition = {
  queryKey: ["items"] as const,
  queryFn: async (): Promise<Item[]> => {
    const { data, error } = await supabase.from("items").select("*").order("purchase_date", { ascending: false });
    if (error) throw error;
    return data as Item[];
  },
};
export const allItemsQuery = queryOptions(itemQueryDefinition);
export const itemsQuery = queryOptions({ ...itemQueryDefinition, select: (data: Item[]) => data.filter((item) => !isItemRemoved(item)) });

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
    const { data: m, error } = await supabase.from("household_members").select("household_id, households(id, name, invite_code, plan)").limit(1).maybeSingle();
    if (error) throw error;
    if (!m) return null;
    const [{ data: members, error: membersError }, { data: effectivePlan, error: planError }] = await Promise.all([
      supabase.from("household_members").select("user_id, email, display_name, color").eq("household_id", m.household_id),
      callStoreRpc(supabase, "get_household_effective_plan", { _household_id: m.household_id }),
    ]);
    if (membersError) throw membersError;
    if (planError && planError.code !== "PGRST202") throw planError;
    const household = m.households as { id: string; name: string; invite_code: string; plan: string };
    return { ...household, plan: effectivePlan ?? household.plan, members: members ?? [] };
  },
});

export const RETURN_LABELS: Record<string, string> = {
  none: "Aucun retour",
  preparing: "En préparation",
  sent: "Envoyé",
  repair: "En réparation",
  replaced: "Remplacé",
  refunded: "Remboursé",
  refused: "Refusé",
};
