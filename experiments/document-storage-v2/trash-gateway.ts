// LAB ONLY. Never mount in a production route or use a hosted project.
import { createClient } from "@supabase/supabase-js";
import type { TrashEntry, TrashGateway } from "../../src/components/DocumentTrashPanel";

type LabOptions = {
  api: string; anonKey: string; accessToken: string; expectedUserId: string;
  pageSize?: number; maxPages?: number;
  /** Undefined is the old all-scopes fixture; a workspace binds one scope. */
  householdId?: string|null;
  /** Trusted local server fixture: derives actor from the verified JWT. */
  restoreTrackedItem?: (entry: {id:string;trashedAt:string;revision:number}, accessToken:string, signal:AbortSignal, householdId?:string|null)=>Promise<unknown>;
};

export function createLabTrashGateway(options: LabOptions): TrashGateway {
  if (process.env.GITHUB_ACTIONS !== "true" || process.env.MG_LOCAL_STORAGE_LAB !== "1" ||
      !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(options.api)) {
    throw Error("Only disposable loopback laboratory access is allowed");
  }
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 5;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
      !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10) throw Error("Invalid page bounds");

  // Fixed end-user JWT: never use the service key, refresh into another session,
  // or accept a caller-supplied owner ID as a database authorization rule.
  const client = createClient(options.api, options.anonKey, {
    global: { headers: { Authorization: "Bearer " + options.accessToken } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const schema = client.schema("mg_doc_lab");
  async function checkUser(signal: AbortSignal) {
    signal.throwIfAborted();
    const { data, error } = await client.auth.getUser(options.accessToken);
    signal.throwIfAborted();
    if (error || data.user?.id !== options.expectedUserId) throw Error("Session unavailable");
    if(options.householdId!=null){
      const membership=await schema.from("members").select("household_id").eq("household_id",options.householdId).eq("user_id",options.expectedUserId).abortSignal(signal).maybeSingle();
      signal.throwIfAborted();
      if(membership.error||!membership.data)throw Error("Scope unavailable");
    }
  }

  async function loadKind(kind: TrashEntry["kind"], signal: AbortSignal) {
    const view = kind === "item" ? "item_trash_revision" : "document_trash";
    const nameColumn = kind === "item" ? "name" : "original_name";
    const entries: TrashEntry[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < maxPages; page++) {
      signal.throwIfAborted();
      const columns = "id," + nameColumn + ",household_id,trashed_at" + (kind === "item" ? ",journaled,revision" : ",lifecycle_revision");
      let query = schema.from(view).select(columns).order("id").limit(pageSize + 1);
      if(options.householdId!==undefined)query=options.householdId===null?query.is("household_id",null):query.eq("household_id",options.householdId);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data, error } = await query.abortSignal(signal);
      signal.throwIfAborted();
      if (error || !Array.isArray(data)) throw Error("Trash listing unavailable");
      const rows = data as unknown as Record<string, unknown>[];
      for (const row of rows.slice(0, pageSize)) {
        const name = row[nameColumn];
        if (typeof row.id !== "string" || typeof name !== "string" ||
            typeof row.trashed_at !== "string" ||
            (row.household_id !== null && typeof row.household_id !== "string") ||
            (options.householdId!==undefined&&row.household_id!==options.householdId) ||
            (cursor !== null && row.id <= cursor)) throw Error("Invalid trash row");
        let revision: number | undefined;
        if (kind === "item") {
          if (row["journaled"] === true && typeof row["revision"] === "number" &&
              Number.isSafeInteger(row["revision"]) && row["revision"] >= 0 && row["revision"] < Number.MAX_SAFE_INTEGER) {
            revision = row["revision"];
          } else if (row["journaled"] !== false || row["revision"] !== null) {
            throw Error("Inconsistent tracked trash state");
          }
        } else {
          const value=row["lifecycle_revision"];
          if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0||value>=Number.MAX_SAFE_INTEGER)
            throw Error("Invalid document revision");
          revision=value;
        }
        entries.push({ id: row.id, kind, name, shared: row.household_id !== null, trashedAt: row.trashed_at,
          ...(revision === undefined ? {} : {revision}) });
        cursor = row.id;
      }
      if (rows.length <= pageSize) return { entries, complete: true };
    }
    return { entries, complete: false };
  }

  return {
    async list(signal) {
      await checkUser(signal);
      const [items, documents] = await Promise.all([loadKind("item", signal), loadKind("document", signal)]);
      await checkUser(signal);
      const entries = [...items.entries, ...documents.entries].sort((a,b) =>
        b.trashedAt.localeCompare(a.trashedAt) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
      return { entries, complete: items.complete && documents.complete };
    },
    async restore(entry, signal) {
      await checkUser(signal);
      if (entry.kind !== "item" && entry.kind !== "document") return { status: "not_available" };
      if (!entry.id || !entry.trashedAt || Number.isNaN(Date.parse(entry.trashedAt))) return { status: "not_available" };
      // Journaled items are restored only through the trusted transaction.
      // Never downgrade to a direct UPDATE on missing, stale or denied receipts.
      if (entry.kind === "item" && entry.revision !== undefined) {
        if (!Number.isSafeInteger(entry.revision) || entry.revision < 0 ||
            entry.revision >= Number.MAX_SAFE_INTEGER || !options.restoreTrackedItem) return {status:"not_available"};
        const result = await options.restoreTrackedItem(
          {id:entry.id,trashedAt:entry.trashedAt,revision:entry.revision},options.accessToken,signal,options.householdId);
        signal.throwIfAborted();
        await checkUser(signal);
        if (!result || typeof result !== "object") return {status:"not_available"};
        const row = result as Record<string,unknown>;
        if(row["id"] !== entry.id || row["trashed_at"] !== null || row["revision"] !== entry.revision+1) return {status:"not_available"};
        return {status:"restored",id:entry.id,kind:"item",trashedAt:null,revision:entry.revision+1};
      }
      const table = entry.kind === "item" ? "items" : "documents";
      // One conditional UPDATE under existing RLS. Keep the exact server
      // timestamp rather than rounding it to JS milliseconds. An old dialog,
      // revoked rights, or a concurrent restore returns no updated row.
      let update = schema.from(table).update({ trashed_at: null }).eq("id", entry.id).eq("trashed_at", entry.trashedAt);
      if(options.householdId!==undefined)update=options.householdId===null?update.is("household_id",null):update.eq("household_id",options.householdId);
      if(entry.kind === "item") update=update.eq("journaled",false);
      else {
        if(typeof entry.revision!=="number"||!Number.isSafeInteger(entry.revision)||entry.revision<0||entry.revision>=Number.MAX_SAFE_INTEGER)return {status:"not_available"};
        update=update.eq("lifecycle_revision",entry.revision);
      }
      const { data, error } = await update.select(entry.kind==="document"?"id,trashed_at,lifecycle_revision":"id,trashed_at").abortSignal(signal);
      signal.throwIfAborted();
      if (error || !Array.isArray(data)) throw Error("Restoration unavailable");
      await checkUser(signal);
      const row = data[0] as unknown as {id?: unknown; trashed_at?: unknown; lifecycle_revision?:unknown} | undefined;
      if (data.length !== 1 || row?.id !== entry.id || row?.trashed_at !== null) return { status: "not_available" };
      if(entry.kind==="document"){
        if(row.lifecycle_revision!==entry.revision!+1)return {status:"not_available"};
        return {status:"restored",id:entry.id,kind:"document",trashedAt:null,revision:entry.revision!+1};
      }
      return { status: "restored", id: entry.id, kind: entry.kind, trashedAt: null };
    },
  };
}
