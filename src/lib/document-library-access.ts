import { supabase } from "@/integrations/supabase/client";
import { todayISO } from "@/lib/items";
import { BackupError, checkBackupSignal } from "@/lib/document-backup";
import { validateBackupAccess } from "@/lib/document-backup-access";
import { collectLibraryFolder, libraryItem, LIBRARY_ITEM_PAGE, validLibraryPathPart, type LibraryEntry, type LibraryFolder } from "@/lib/document-library";

async function requireUser(signal?: AbortSignal): Promise<string> {
  checkBackupSignal(signal);
  const { data, error } = await supabase.auth.getUser();
  checkBackupSignal(signal);
  if (error || !data.user?.id) throw new BackupError("access");
  return data.user.id;
}

async function requireSession(owner: string, signal?: AbortSignal) {
  checkBackupSignal(signal);
  const { data, error } = await supabase.auth.getSession();
  checkBackupSignal(signal);
  if (error || data.session?.user.id !== owner) throw new BackupError("access");
}

export type LibraryPage = { owner: string; folders: LibraryFolder[]; nextCursor: string | null };

/** Read the user's current authorized items, not a possibly stale UI cache.
 * Keyset paging is ordered by the unique object id. The storage client is always the user's own client.
 */
export async function loadLibraryPage(options: { owner?: string; cursor?: string; signal?: AbortSignal } = {}): Promise<LibraryPage> {
  const { signal, cursor } = options;
  const owner = await requireUser(signal);
  if (options.owner !== undefined && owner !== options.owner) throw new BackupError("access");
  await requireSession(owner, signal);
  if (cursor && !validLibraryPathPart(cursor)) throw new BackupError("selection");
  let query = supabase.from("items").select("*").order("id", { ascending: true }).limit(LIBRARY_ITEM_PAGE + 1);
  if (cursor) query = query.gt("id", cursor);
  const { data, error } = await query;
  await requireSession(owner, signal);
  if (error || !data) throw new BackupError("listing");
  const items = data.slice(0, LIBRARY_ITEM_PAGE);
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => !validLibraryPathPart(id) || id === cursor)) throw new BackupError("listing");

  const folders: LibraryFolder[] = [];
  for (const item of items) {
    await requireSession(owner, signal);
    const folder = await collectLibraryFolder(libraryItem(item, todayISO()), async (offset, limit) => {
      await requireSession(owner, signal);
      const { data: files, error: listError } = await supabase.storage.from("receipts").list(item.id, {
        limit, offset, sortBy: { column: "name", order: "asc" },
      });
      if (listError || !files) throw new BackupError("listing");
      return files.map((file) => {
        const value: unknown = file.metadata?.size;
        const size = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null;
        return { name: file.name, id: file.id ?? null, size: size !== null && Number.isSafeInteger(size) && size >= 0 ? size : null };
      });
    }, () => checkBackupSignal(signal));
    await requireSession(owner, signal);
    folders.push(folder);
  }

  // Reject the whole page if authorization disappeared while loading the folders.
  if (ids.length) await validateBackupAccess(owner, ids, signal, items.map(({id,user_id,household_id}) => ({id,user_id,household_id})));
  else if (await requireUser(signal) !== owner) throw new BackupError("access");
  return { owner, folders, nextCursor: data.length > LIBRARY_ITEM_PAGE ? ids.at(-1) ?? null : null };
}

/** Recheck previously displayed folders as well as a newly loaded page.
 * Split into bounded reads; a single failure invalidates the displayed cache. */
export async function validateLibraryFolders(owner: string, folders: readonly LibraryFolder[], signal?: AbortSignal) {
  for (let offset=0; offset<folders.length; offset+=100) {
    const batch=folders.slice(offset,offset+100);
    await validateBackupAccess(owner,batch.map(f=>f.item.id),signal,batch.map(f=>f.item.access));
  }
}

/** Fetch an original through RLS; never use a public URL or a service-role key. */
export async function downloadLibraryEntry(owner: string, entry: LibraryEntry, signal?: AbortSignal): Promise<Blob> {
  if (!validLibraryPathPart(entry.item.id) || !validLibraryPathPart(entry.storageName) ||
      entry.storageName === ".emptyFolderPlaceholder" || entry.storageName.endsWith(".ocr.txt")) {
    throw new BackupError("selection");
  }
  await validateBackupAccess(owner, [entry.item.id], signal, [entry.item.access]);
  const { data, error } = await supabase.storage.from("receipts").download(entry.item.id + "/" + entry.storageName);
  checkBackupSignal(signal);
  if (error || !data) throw new BackupError("download");
  if (entry.size !== null && data.size !== entry.size) throw new BackupError("changed");
  await validateBackupAccess(owner, [entry.item.id], signal, [entry.item.access]);
  return data;
}
