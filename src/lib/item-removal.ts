/** Candidate server contract: only reversible state, never DELETE or Storage mutation. */
export type ItemRemovalState = {
  id: string;
  user_id: string;
  household_id: string | null;
  removed_at?: string | null;
  removal_revision?: number;
};

export function isItemRemoved(item: { removed_at?: unknown }): boolean {
  return item.removed_at !== undefined && item.removed_at !== null;
}

function validTime(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

export function supportsItemRemoval(item: ItemRemovalState): item is ItemRemovalState & { removed_at: string | null; removal_revision: number } {
  return typeof item.id === "string" && item.id.length > 0 &&
    typeof item.user_id === "string" && item.user_id.length > 0 &&
    (item.household_id === null || typeof item.household_id === "string") &&
    typeof item.removal_revision === "number" && Number.isInteger(item.removal_revision) &&
    item.removal_revision >= 0 && item.removal_revision < 2147483647 &&
    (item.removed_at === null || validTime(item.removed_at));
}

type SessionResult = { data: { session: { user: { id: string } } | null }; error?: unknown };
type RemovalClient = {
  auth: { getSession: () => PromiseLike<SessionResult> };
  rpc: (fn: "change_item_removal_state", args: {
    p_item: string; p_owner: string; p_household: string | null; p_revision: number; p_remove: boolean;
  }) => PromiseLike<{ data: unknown; error: unknown }>;
};
export type RemovalReceipt = { id: string; revision: number; removedAt: string | null };

/** A missing capability, changed session, conflict or ambiguous response is not a success.
 * The server derives authorization from JWT and rechecks the current scope.
 * Never repeat an uncertain mutation automatically. */
export async function requestItemRemoval(client: unknown, item: ItemRemovalState, actorId: string, remove: boolean): Promise<RemovalReceipt> {
  if (!actorId || !supportsItemRemoval(item) || isItemRemoved(item) === remove) throw new Error("removal_unavailable");
  const api = client as RemovalClient;
  const before = await api.auth.getSession();
  if (before.error || before.data.session?.user.id !== actorId) throw new Error("removal_session_changed");
  const result = await api.rpc("change_item_removal_state", {
    p_item: item.id, p_owner: item.user_id, p_household: item.household_id,
    p_revision: item.removal_revision, p_remove: remove,
  });
  const after = await api.auth.getSession();
  if (result.error || after.error || after.data.session?.user.id !== actorId ||
      !result.data || typeof result.data !== "object") throw new Error("removal_unconfirmed");
  const receipt = result.data as Partial<RemovalReceipt>;
  if (receipt.id !== item.id || receipt.revision !== item.removal_revision + 1 ||
      (remove ? !validTime(receipt.removedAt) : receipt.removedAt !== null)) throw new Error("removal_unconfirmed");
  return receipt as RemovalReceipt;
}
