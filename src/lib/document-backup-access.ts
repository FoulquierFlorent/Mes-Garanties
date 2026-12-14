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

export type DocumentAccessSnapshot = Pick<Item, "id" | "user_id" | "household_id">;

function scopeSnapshot(item: DocumentAccessSnapshot): DocumentAccessSnapshot {
  if (typeof item.id !== "string" || !item.id || typeof item.user_id !== "string" || !item.user_id ||
      (item.household_id !== null && (typeof item.household_id !== "string" || !item.household_id)))
    throw new BackupError("access");
  return { id: item.id, user_id: item.user_id, household_id: item.household_id };
}

function requireExpectedScope(items: DocumentAccessSnapshot[], expected?: readonly DocumentAccessSnapshot[]) {
  if (expected === undefined) return;
  const byId = new Map(expected.map(item => [item.id, scopeSnapshot(item)]));
  if (expected.length !== items.length || byId.size !== items.length ||
      items.some(item => {
        const previous = byId.get(item.id);
        return !previous || previous.user_id !== item.user_id || previous.household_id !== item.household_id;
      })) throw new BackupError("access");
}

async function readAuthorizedItems(ids: string[], userId: string, signal?: AbortSignal, expected?: readonly DocumentAccessSnapshot[]): Promise<Item[]> {
  await requireSameSession(userId, signal);
  const { data, error } = await supabase.from("items").select("*").in("id", ids);
  await requireSameSession(userId, signal);
  if (error || !data || data.length !== ids.length) throw new BackupError("access");
  const byId = new Map(data.map((item) => [item.id, item]));
  if (byId.size !== ids.length) throw new BackupError("access");
  const items = ids.map((id) => {
    const item = byId.get(id);
    if (!item) throw new BackupError("access");
    return item;
  });
  const snapshots = items.map(scopeSnapshot);
  requireExpectedScope(snapshots, expected);
  if (snapshots.some(item => item.household_id === null && item.user_id !== userId)) throw new BackupError("access");
  const households = [...new Set(snapshots.flatMap(item => item.household_id === null ? [] : [item.household_id]))];
  if (households.length) {
    const { data: memberships, error: membershipError } = await supabase.from("household_members")
      .select("household_id").eq("user_id", userId).in("household_id", households);
    await requireSameSession(userId, signal);
    const current = new Set(memberships?.map(row => row.household_id) ?? []);
    if (membershipError || !memberships || households.some(id => !current.has(id))) throw new BackupError("access");
  }
  return items;
}

/** Recheck the real signed-in account and access before offering a prepared archive. */
export async function validateBackupAccess(userId: string, ids: string[], signal?: AbortSignal, expected?: readonly DocumentAccessSnapshot[]) {
  const selected = validateBackupSelection(ids);
  if (await requireUser(signal) !== userId) throw new BackupError("access");
  await readAuthorizedItems(selected, userId, signal, expected);
}

export async function prepareDocumentBackup(ids: string[], options: { signal?: AbortSignal; onProgress?: (p: BackupProgress) => void; expected?: readonly DocumentAccessSnapshot[] } = {}) {
  const selected = validateBackupSelection(ids);
  const userId = await requireUser(options.signal);
  const items = await readAuthorizedItems(selected, userId, options.signal, options.expected);
  const scopes = items.map(scopeSnapshot);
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
  await validateBackupAccess(userId, selected, options.signal, scopes);
  return { ...result, userId, ids: selected, scopes, filename: "mes-garanties-sauvegarde-" + todayISO() + ".zip" };
}
