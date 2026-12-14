/**
 * The existing storage and item endpoints have no common transaction.
 * Listing empty folders and then deleting an item can orphan an upload
 * which another client started concurrently. Fail closed in Lot A.
 *
 * No Supabase call, storage inspection, deletion, or fake archive.
 * Account erasure is a different workflow and is not changed here.
 * Legacy clients/direct APIs still require a separately authorized server
 * solution before this policy can be considered globally enforced.
 */
export type ItemDeletionResult = { deleted: false; reason: "safe_removal_unavailable" };

export async function deleteItemWithFiles(_itemId: string): Promise<ItemDeletionResult> {
  return { deleted: false, reason: "safe_removal_unavailable" };
}
