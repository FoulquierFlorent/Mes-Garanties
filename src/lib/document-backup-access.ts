import { supabase } from "@/integrations/supabase/client";
import { todayISO, type Item } from "@/lib/items";
import { BackupError, buildDocumentBackup, checkBackupSignal, validateBackupSelection, type BackupProgress, type BackupSource } from "@/lib/document-backup";

async function requireUser(signal?: AbortSignal): Promise<string> {
  checkBackupSignal(signal);
  const { data, error } = await supabase.auth.getUser();
  checkBackupSignal(signal);
  if (error || !data.user?.id) throw new BackupError("access");
  return data.user.id;
}

async function requireSameSession(userId: string, signal?: AbortSignal) {
  checkBackupSignal(signal);
  const { data, error } = await supabase.auth.getSession();
  checkBackupSignal(signal);
  if (error || data.session?.user.id !== userId) throw new BackupError("access");
}

async function readAuthorizedItems(ids: string[], userId: string, signal?: AbortSignal): Promise<Item[]> {
  await requireSameSession(userId, signal);
  const { data, error } = await supabase.from("items").select("*").in("id", ids);
  await requireSameSession(userId, signal);
  if (error || !data || data.length !== ids.length) throw new BackupError("access");
  const byId = new Map(data.map((item) => [item.id, item]));
  return ids.map((id) => {
    const item = byId.get(id);
    if (!item) throw new BackupError("access");
    return item;
  });
}

/** Recheck the real signed-in account and access before offering a prepared archive. */
export async function validateBackupAccess(userId: string, ids: string[], signal?: AbortSignal) {
  const selected = validateBackupSelection(ids);
  if (await requireUser(signal) !== userId) throw new BackupError("access");
  await readAuthorizedItems(selected, userId, signal);
}

export async function prepareDocumentBackup(ids: string[], options: { signal?: AbortSignal; onProgress?: (p: BackupProgress) => void } = {}) {
  const selected = validateBackupSelection(ids);
  const userId = await requireUser(options.signal);
  const items = await readAuthorizedItems(selected, userId, options.signal);
  const source: BackupSource = {
    list: async (bucket, itemId, offset, limit) => {
      await requireSameSession(userId, options.signal);
      const { data, error } = await supabase.storage.from(bucket).list(itemId, { limit, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !data) throw new BackupError("listing");
      return data.map((file) => {
        const size: unknown = file.metadata?.size;
        return { name: file.name, isFolder: file.id == null, size: typeof size === "number" ? size : typeof size === "string" && /^\d+$/.test(size) ? Number(size) : null };
      });
    },
    download: async (bucket, path) => {
      await requireSameSession(userId, options.signal);
      const { data, error } = await supabase.storage.from(bucket).download(path);
      if (error || !data) throw new BackupError("download");
      return data;
    },
  };
  const result = await buildDocumentBackup(items, source, { ...options, today: todayISO() });
  await validateBackupAccess(userId, selected, options.signal);
  return { ...result, userId, ids: selected, filename: "mes-garanties-sauvegarde-" + todayISO() + ".zip" };
}
