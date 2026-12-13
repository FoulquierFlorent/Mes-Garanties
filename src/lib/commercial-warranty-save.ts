import { OPTIONAL_WARRANTY_KEYS, parseCommercialTerm, readCommercialTerm, withCommercialTerm, type CommercialKey, type CommercialTerm } from "@/lib/commercial-warranty";
import type { WarrantyItem } from "@/lib/warranty";

export type LegacyYearKey = `${CommercialKey}_warranty_years`;
export type CommercialSnapshot = WarrantyItem & { id: string; revision: number };
export type CommercialPatch = {
  warranty_details: Record<string, unknown>;
} & Partial<Record<LegacyYearKey, null>>;
// The runtime whitelist below is authoritative. A string index avoids the
// implicit Object.constructor member of a literal mapped type.
export type CommercialChanges = Partial<Record<string, CommercialTerm>>;
export type SaveResult =
  | { status: "saved"; snapshot: CommercialSnapshot }
  | { status: "conflict" | "unconfirmed" };
export type CommercialSaveGateway = {
  compareAndSet: (id: string, revision: number, patch: CommercialPatch, signal: AbortSignal) => Promise<CommercialSnapshot | null>;
};

/** New item or edit: preserve all unrelated metadata and only retire legacy
 * year columns explicitly superseded by custom terms. Older app versions
 * cannot display these new terms; activation requires a compatibility gate. */
export function buildCommercialPatch(details: unknown, changes: CommercialChanges): CommercialPatch {
  let result: Record<string, unknown>;
  if (details == null) result = {};
  else if (typeof details === "object" && !Array.isArray(details)) result = { ...details };
  else throw Error("Existing details require review");
  const years: Partial<Record<LegacyYearKey, null>> = {};
  const entries = Object.entries(changes);
  if (!entries.length) throw Error("No warranty change");
  for (const [rawKey, rawTerm] of entries) {
    if (!(OPTIONAL_WARRANTY_KEYS as readonly string[]).includes(rawKey)) throw Error("Only commercial warranties can be modified");
    const key = rawKey as CommercialKey;
    const term = parseCommercialTerm(rawTerm);
    if (!term) throw Error("Invalid commercial term");
    result = withCommercialTerm(result, key, term);
    years[(key + "_warranty_years") as LegacyYearKey] = null;
  }
  return { warranty_details: result, ...years };
}

/** Candidate persistence contract. compareAndSet must be atomic, enforce
 * current user/household rights and compare the actual server revision.
 * A transport error may mean a committed write with a lost response: never
 * blindly replay it, and never claim success without a verified row. */
export async function saveCommercialChanges(
  gateway: CommercialSaveGateway, baseline: CommercialSnapshot,
  changes: CommercialChanges, signal: AbortSignal,
): Promise<SaveResult> {
  signal.throwIfAborted();
  if (!baseline.id || !Number.isSafeInteger(baseline.revision) || baseline.revision < 0 || baseline.revision >= Number.MAX_SAFE_INTEGER) throw Error("Invalid baseline");
  const patch = buildCommercialPatch(baseline.warranty_details, changes);
  try {
    const next = await gateway.compareAndSet(baseline.id, baseline.revision, patch, signal);
    signal.throwIfAborted();
    if (!next) return { status: "conflict" };
    if (next.id !== baseline.id || next.revision !== baseline.revision + 1) return { status: "unconfirmed" };
    for (const key of OPTIONAL_WARRANTY_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(changes,key)) continue;
      const desired = parseCommercialTerm(changes[key]);
      const actual = readCommercialTerm(next,key);
      const legacy = next[(key + "_warranty_years") as LegacyYearKey];
      if (!desired || actual.state !== "recorded" || actual.source !== "custom" ||
          JSON.stringify(actual.term) !== JSON.stringify(desired) || legacy !== null) return { status: "unconfirmed" };
    }
    return { status: "saved", snapshot: next };
  } catch (error) {
    if (signal.aborted) throw error;
    return { status: "unconfirmed" };
  }
}
