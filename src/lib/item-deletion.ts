import { supabase } from "@/integrations/supabase/client";

const ITEM_BUCKETS = ["receipts", "item-photos"] as const;

export type ItemDeletionResult =
  | { deleted: true }
  | { deleted: false; reason: "attachments" | "storage_unavailable" | "delete_failed" };

/**
 * Do not delete the user's documents as a side effect of deleting an item.
 * Only an item whose two folders can be inspected and are empty may be deleted.
 * A storage failure is not proof of an empty folder. This client-side check is
 * intentionally conservative; atomic deletion/archiving requires a server-side design.
 */
export async function deleteItemWithFiles(itemId: string): Promise<ItemDeletionResult> {
  for (const bucket of ITEM_BUCKETS) {
    try {
      const { data: files, error } = await supabase.storage.from(bucket).list(itemId, { limit: 100 });
      if (error || !Array.isArray(files)) return { deleted: false, reason: "storage_unavailable" };
      if (files.some((f) => f.name !== ".emptyFolderPlaceholder") || files.length >= 100) {
        return { deleted: false, reason: "attachments" };
      }
    } catch {
      return { deleted: false, reason: "storage_unavailable" };
    }
  }
  try {
    const { data, error } = await supabase.from("items").delete().eq("id", itemId).select("id").maybeSingle();
    if (error || data?.id !== itemId) return { deleted: false, reason: "delete_failed" };
    return { deleted: true };
  } catch {
    return { deleted: false, reason: "delete_failed" };
  }
}
