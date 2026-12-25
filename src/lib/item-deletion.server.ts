import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const pageSize = 100;

// 0036 reserves deleted IDs in the same transaction. Another object cannot take
// over this prefix, even if an upload or a second deletion overlaps this request.
async function cleanupConfirmedItem(id: string) {
  try {
    const check = await supabaseAdmin.from("items").select("id").eq("id", id).maybeSingle();
    if (check.error || check.data !== null) return false;

    for (const bucket of ["receipts", "item-photos"] as const) {
      const storage = supabaseAdmin.storage.from(bucket);
      // Always read from offset zero: successful removals shift every later entry.
      for (let page = 0; ; page++) {
        const { data: files, error } = await storage.list(id, { limit: pageSize });
        if (error || !files) return false;
        if (!files.length) break;
        // Bound retries even if Storage keeps returning the same list. Never
        // interpret a nested folder, path segment or URL as a document name.
        if (
          page >= 10 ||
          files.some(
            (f) =>
              !f.id ||
              typeof f.name !== "string" ||
              !/^[\w.-]+$/.test(f.name) ||
              f.name === "." ||
              f.name === "..",
          )
        ) {
          return false;
        }
        const paths = files.map((f) => `${id}/${f.name}`);
        const { data: removed, error: removeError } = await storage.remove(paths);
        if (removeError || removed?.length !== paths.length) return false;
      }
    }
    return true;
  } catch {
    // The row was already deleted. Do not report the whole operation as failed.
    return false;
  }
}

export async function deleteAuthorizedItem(caller: SupabaseClient<Database>, id: string) {
  const failure = { deleted: false, fileCleanupWarning: false };
  if (!uuid.test(id)) return failure;
  // Only the signed-in client may delete the row. Its RLS policies govern
  // personal and shared items. A zero-row response is not a confirmation.
  const { data, error } = await caller
    .from("items")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error || data?.id !== id) return failure;
  return { deleted: true, fileCleanupWarning: !(await cleanupConfirmedItem(id)) };
}

// These IDs come only from the server's personal / sole-member household plan.
export async function deleteAccountItems(userId: string, ids: string[], soleHouseholds: string[]) {
  if (!ids.length) return;
  if (![...ids, ...soleHouseholds].every((id) => uuid.test(id)))
    throw new Error("invalid_item_scope");
  const pending = supabaseAdmin.from("items").delete().eq("user_id", userId).in("id", ids);
  const scope = soleHouseholds.length
    ? pending.or(`household_id.is.null,household_id.in.(${soleHouseholds.join(",")})`)
    : pending.is("household_id", null);
  const { data, error } = await scope.select("id");
  if (error || !data) throw new Error("account_item_delete_failed");
  const removed = new Set(data.map((row) => row.id));
  let complete = removed.size === ids.length;
  for (const id of ids) {
    if (!removed.has(id) || !(await cleanupConfirmedItem(id))) complete = false;
  }
  if (!complete) throw new Error("account_item_cleanup_incomplete");
}
