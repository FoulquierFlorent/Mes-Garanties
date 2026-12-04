import type { PostgrestError } from "@supabase/supabase-js";

export type StoreCheckoutState = {
  unresolved_store?: string | null;
  billing_overlap?: boolean | null;
};

export type StoreRpcMap = {
  get_household_effective_plan: {
    args: {
      _household_id: string;
    };
    returns: string | null;
  };
  get_store_checkout_state: {
    args: {
      _household_id: string;
    };
    returns: StoreCheckoutState | null;
  };
  claim_free_inventory_pdf: {
    args: {
      _household_id: string;
    };
    returns: boolean | null;
  };
  reserve_store_checkout: {
    args: {
      _household_id: string;
      _store: "apple" | "google";
      _replacing: boolean;
      _product: string;
    };
    returns: string | null;
  };
  finish_store_checkout: {
    args: {
      _household_id: string;
      _purchaser_id: string;
      _store: "apple" | "google";
      _reservation_id: string;
    };
    returns: null;
  };
  resolve_verified_store_checkout: {
    args: {
      _household_id: string;
      _purchaser_id: string;
      _store: "apple" | "google";
      _product: string;
      _transaction_key: string;
      _purchased_at: string;
      _terminal: boolean;
      _reservation_id?: string;
    };
    returns: null;
  };
  can_start_store_purchase: {
    args: {
      _household_id: string;
      _store: "apple" | "google";
      _replacing: boolean;
    };
    returns: boolean;
  };
  record_apple_household_entitlement: {
    args: {
      _household_id: string;
      _purchaser_id: string;
      _original_transaction_id: string;
      _plan: string;
      _active: boolean;
      _expires_at: string;
      _signed_at: string;
      _checked_at: string;
    };
    returns: string | null;
  };
  record_google_play_household_entitlement: {
    args: {
      _household_id: string;
      _purchaser_id: string;
      _token_hash: string;
      _linked_hash: string | null;
      _plan: string;
      _active: boolean;
      _expires_at: string | null;
      _checked_at: string;
    };
    returns: string | null;
  };
};

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: PostgrestError | null }> & {
    maybeSingle?: () => PromiseLike<{ data: unknown; error: PostgrestError | null }>;
  };
};

export async function callStoreRpc<K extends keyof StoreRpcMap>(
  client: unknown,
  fn: K,
  args: StoreRpcMap[K]["args"],
): Promise<{ data: StoreRpcMap[K]["returns"] | null; error: PostgrestError | null }> {
  const { data, error } = await (client as UntypedRpcClient).rpc(
    fn,
    args as Record<string, unknown>,
  );
  return { data: (data as StoreRpcMap[K]["returns"] | null) ?? null, error };
}

export async function callStoreRpcSingle<K extends keyof StoreRpcMap>(
  client: unknown,
  fn: K,
  args: StoreRpcMap[K]["args"],
): Promise<{ data: StoreRpcMap[K]["returns"] | null; error: PostgrestError | null }> {
  const call = (client as UntypedRpcClient).rpc(fn, args as Record<string, unknown>);
  const { data, error } = call.maybeSingle ? await call.maybeSingle() : await call;
  return { data: (data as StoreRpcMap[K]["returns"] | null) ?? null, error };
}

type EntitlementRow = {
  household_id: string;
  purchaser_id: string;
  token_hash?: string;
};

type StoreTableQuery = {
  select: (columns: string) => StoreTableQuery;
  eq: (column: string, value: unknown) => StoreTableQuery;
  is: (column: string, value: null) => StoreTableQuery;
  maybeSingle: () => PromiseLike<{ data: EntitlementRow | null; error: PostgrestError | null }>;
};

type UntypedFromClient = {
  from: (table: string) => StoreTableQuery;
};

export function fromStoreTable(
  client: unknown,
  table: "apple_household_entitlements" | "google_play_household_entitlements" | "store_checkout_reservations",
): StoreTableQuery {
  return (client as UntypedFromClient).from(table);
}