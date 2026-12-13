import type { WarrantyItem } from "@/lib/warranty";
import { warrantyEnd } from "@/lib/warranty-dates";

export const OPTIONAL_WARRANTY_KEYS = ["store", "brand", "constructor", "extension", "repair"] as const;

export type CommercialKey = typeof OPTIONAL_WARRANTY_KEYS[number];
export type CommercialTerm =
  | { mode: "months"; startDate: string; months: number }
  | { mode: "date"; startDate: string; endDate: string }
  | { mode: "lifetime"; startDate: string }
  | { mode: "unknown"; startDate?: string };
export type CommercialState =
  | { state: "absent" }
  | { state: "invalid" }
  | { state: "recorded"; term: CommercialTerm; source: "custom" | "legacy" };
export type CommercialStatus = "not_recorded" | "unknown" | "future" | "dated_active" | "expired" | "lifetime_declared";

const FIELD = "commercial_terms_v1";
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const isKey = (key: string): key is CommercialKey => (OPTIONAL_WARRANTY_KEYS as readonly string[]).includes(key);

export function isCivilDate(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function endForMonths(start: string, months: number): string | null {
  if (!isCivilDate(start) || !Number.isSafeInteger(months) || months < 1 || months > 1200) return null;
  try {
    const end = warrantyEnd(start, months);
    return isCivilDate(end) && end >= start ? end : null;
  } catch { return null; }
}

export function parseCommercialTerm(value: unknown): CommercialTerm | null {
  if (!record(value)) return null;
  const start = value["startDate"];
  if (value["mode"] === "unknown") {
    if (start === undefined || start === "") return { mode: "unknown" };
    return isCivilDate(start) ? { mode: "unknown", startDate: start } : null;
  }
  if (!isCivilDate(start)) return null;
  if (value["mode"] === "months" && typeof value["months"] === "number" && endForMonths(start, value["months"])) {
    return { mode: "months", startDate: start, months: value["months"] };
  }
  if (value["mode"] === "date" && isCivilDate(value["endDate"]) && value["endDate"] >= start) {
    return { mode: "date", startDate: start, endDate: value["endDate"] };
  }
  if (value["mode"] === "lifetime") return { mode: "lifetime", startDate: start };
  return null;
}

/** Do not fall back to a dated legacy warranty when a custom value is
 * present but invalid; expose the uncertainty instead of inventing an expiry. */
export function readCommercialTerm(item: WarrantyItem, key: CommercialKey): CommercialState {
  if (!isKey(key)) return { state: "invalid" };
  const details = item.warranty_details;
  if (record(details) && own(details, FIELD)) {
    const custom = details[FIELD];
    if (!record(custom)) return { state: "invalid" };
    if (own(custom, key)) {
      const term = parseCommercialTerm(custom[key]);
      return term ? { state: "recorded", term, source: "custom" } : { state: "invalid" };
    }
  }
  const years = item[(key + "_warranty_years") as keyof WarrantyItem];
  if (years === undefined || years === null || years === 0) return { state: "absent" };
  if (typeof years !== "number" || !Number.isSafeInteger(years) || years < 1 || years > 100) return { state: "invalid" };
  const detail = record(details) ? details[key] : undefined;
  const savedStart = record(detail) ? detail["start_date"] : undefined;
  const startDate = savedStart === undefined || savedStart === "" || savedStart === null ? item.purchase_date : savedStart;
  const term = parseCommercialTerm({ mode: "months", startDate, months: years * 12 });
  return term ? { state: "recorded", term, source: "legacy" } : { state: "invalid" };
}

/** For an explicit dated term only. Lifetime or unknown terms never produce
 * a made-up expiration or email reminder. */
export function commercialExpiry(term: CommercialTerm): string | null {
  const valid = parseCommercialTerm(term);
  if (!valid) return null;
  if (valid.mode === "date") return valid.endDate;
  if (valid.mode === "months") return endForMonths(valid.startDate, valid.months);
  return null;
}
export function commercialStatus(value: CommercialState, today: string): CommercialStatus {
  if (value.state === "absent") return "not_recorded";
  if (value.state === "invalid" || !isCivilDate(today)) return "unknown";
  const term = parseCommercialTerm(value.term);
  if (!term || term.mode === "unknown") return "unknown";
  if (term.startDate > today) return "future";
  if (term.mode === "lifetime") return "lifetime_declared";
  const end = commercialExpiry(term);
  return end === null ? "unknown" : end < today ? "expired" : "dated_active";
}

/** Pure candidate merge. The caller must reload authoritative details and
 * perform a compare-and-set / atomic server merge before actual persistence.
 * Keep contract files, conditions, legal context and unrelated warranty fields. */
export function withCommercialTerm(details: unknown, key: CommercialKey, term: CommercialTerm): Record<string, unknown> {
  if (!isKey(key)) throw Error("Only optional commercial warranties are supported");
  const parsed = parseCommercialTerm(term);
  if (!parsed) throw Error("Invalid commercial term");
  if (details != null && !record(details)) throw Error("Existing details require review");
  const original = record(details) ? details : {};
  const existing = original[FIELD];
  if (own(original, FIELD) && !record(existing)) throw Error("Existing commercial terms require review");
  return { ...original, [FIELD]: { ...(record(existing) ? existing : {}), [key]: parsed } };
}

export type CommercialDraft = { mode: "months" | "years" | "date" | "lifetime" | "unknown"; startDate: string; duration: string; endDate: string };
export function commercialDraft(term: CommercialTerm | null, suggestedStart: string): CommercialDraft {
  const startDate = term ? term.startDate ?? "" : (isCivilDate(suggestedStart) ? suggestedStart : "");
  return { mode: term?.mode ?? "months", startDate,
    duration: term?.mode === "months" ? String(term.months) : "",
    endDate: term?.mode === "date" ? term.endDate : "" };
}
export function termFromDraft(draft: CommercialDraft): CommercialTerm | null {
  if (draft.mode === "months" || draft.mode === "years") {
    if (!/^[1-9]\d*$/.test(draft.duration)) return null;
    return parseCommercialTerm({ mode: "months", startDate: draft.startDate, months: Number(draft.duration) * (draft.mode === "years" ? 12 : 1) });
  }
  if (draft.mode === "date") return parseCommercialTerm({ mode: "date", startDate: draft.startDate, endDate: draft.endDate });
  return parseCommercialTerm({ mode: draft.mode, startDate: draft.startDate });
}
