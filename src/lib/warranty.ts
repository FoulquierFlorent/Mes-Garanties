import { adjustedLegalEnd, parseRepairs, repairHistoryNeedsReview } from "@/lib/repairs";
import { parseWarrantyDate as parse, addMonths, toISO, warrantyEnd } from "@/lib/warranty-dates";
import { OPTIONAL_WARRANTY_KEYS, readCommercialTerm, commercialExpiry, commercialStatus, isCivilDate } from "@/lib/commercial-warranty";
export { toISO, warrantyEnd } from "@/lib/warranty-dates";
export { OPTIONAL_WARRANTY_KEYS } from "@/lib/commercial-warranty";

export type AlertKey = "6m" | "3m" | "1m" | "1w";

export const ALERT_OPTIONS: { key: AlertKey; label: string }[] = [
  { key: "6m", label: "6 mois avant la fin de la garantie" },
  { key: "3m", label: "3 mois avant la fin de la garantie" },
  { key: "1m", label: "1 mois avant la fin de la garantie" },
  { key: "1w", label: "1 semaine avant la fin de la garantie" },
];

/** Libellés courts de délai d'alerte, utilisés quand la garantie concernée est déjà nommée à côté. */
export const ALERT_LEAD_LABELS: Record<AlertKey, string> = {
  "6m": "6 mois avant la fin",
  "3m": "3 mois avant la fin",
  "1m": "1 mois avant la fin",
  "1w": "1 semaine avant la fin",
};

export function firstYearReminder(purchaseDate: string): string {
  return warrantyEnd(purchaseDate, 12);
}

export const WARRANTY_YEARS = Array.from({ length: 100 }, (_, i) => i + 1);
export const yearsLabel = (years: number) => `${years} ${years === 1 ? "an" : "ans"}`;

/** Les 6 garanties suivies par l'application. */
export type WarrantyKey = "base" | "store" | "brand" | "constructor" | "extension" | "repair";

export const WARRANTY_LABELS: Record<WarrantyKey, string> = {
  base: "Garantie légale de conformité",
  store: "Garantie magasin",
  brand: "Garantie de marque",
  constructor: "Garantie constructeur",
  extension: "Garantie d’extension",
  repair: "Garantie de réparation",
};

export type WarrantyItem = {
  purchase_date: string;
  warranty_months: number;
  store_warranty_years?: number | null;
  brand_warranty_years?: number | null;
  constructor_warranty_years?: number | null;
  extension_warranty_years?: number | null;
  repair_warranty_years?: number | null;
  warranty_details?: unknown;
  repairs?: unknown;
};

export type WarrantyDetail = { provider?: string; start_date?: string; conditions?: string; contract_file?: string };
export function warrantyDetail(item: { warranty_details?: unknown }, key: WarrantyKey): WarrantyDetail {
  const d = item.warranty_details;
  if (!d || typeof d !== "object") return {};
  const v = (d as Record<string, unknown>)[key];
  return v && typeof v === "object" ? (v as WarrantyDetail) : {};
}

export type Warranty = { key: WarrantyKey; label: string; end: string };

/** Échéance légale initiale, avant les prolongations liées aux réparations. */
export function baseWarrantyEnd(item: WarrantyItem): string | null {
  if (!Number.isSafeInteger(item.warranty_months) || item.warranty_months <= 0) return null;
  const start = warrantyDetail(item, "base").start_date || item.purchase_date;
  if (!isCivilDate(start)) return null;
  try {
    const end = warrantyEnd(start, item.warranty_months);
    return isCivilDate(end) && end >= start ? end : null;
  } catch { return null; }
}

export function itemWarranties(item: WarrantyItem): Warranty[] {
  const warranties: Warranty[] = [];
  const baseEnd = baseWarrantyEnd(item);
  const adjusted=repairHistoryNeedsReview(item.repairs)?null:adjustedLegalEnd(baseEnd,parseRepairs(item.repairs));
  if (adjusted) warranties.push({ key: "base", label: WARRANTY_LABELS.base, end: adjusted });
  for (const key of OPTIONAL_WARRANTY_KEYS) {
    const value = readCommercialTerm(item, key);
    if (value.state !== "recorded") continue;
    const end = commercialExpiry(value.term);
    if (end) warranties.push({ key, label: WARRANTY_LABELS[key], end });
  }
  return warranties;
}

export function alertDate(endDate: string, key: AlertKey): string {
  const end = parse(endDate);
  if (key === "6m") return toISO(addMonths(end, -6));
  if (key === "3m") return toISO(addMonths(end, -3));
  if (key === "1m") return toISO(addMonths(end, -1));
  const r = new Date(end);
  r.setUTCDate(r.getUTCDate() - 7);
  return toISO(r);
}

export function daysLeft(endDate: string, today: string): number {
  return Math.round((parse(endDate).getTime() - parse(today).getTime()) / 86400000);
}

export type Status = "expired" | "soon" | "active";
export function status(endDate: string, today: string): Status {
  const d = daysLeft(endDate, today);
  if (d < 0) return "expired";
  if (d <= 90) return "soon";
  return "active";
}

/** Includes declarations without dates; unlike the deadline list, these
 * entries must remain visible and prevent a misleading expired-only archive. */
export type WarrantySummaryStatus = Status | "future" | "lifetime" | "unknown";
export type WarrantySummary = { key: WarrantyKey; label: string; end: string | null; status: WarrantySummaryStatus };
export const WARRANTY_SUMMARY_STATUS: Record<WarrantySummaryStatus, string> = {
  active: "Active", soon: "Bientôt expirée", expired: "Expirée",
  future: "À venir", lifetime: "À vie déclarée", unknown: "À vérifier",
};
export function itemWarrantySummaries(item: WarrantyItem, today: string): WarrantySummary[] {
  const summaries: WarrantySummary[] = [];
  const base = baseWarrantyEnd(item);
  const end=repairHistoryNeedsReview(item.repairs)?null:adjustedLegalEnd(base,parseRepairs(item.repairs));
  if (end) {
    summaries.push({ key: "base", label: WARRANTY_LABELS.base, end, status: status(end, today) });
  } else if (item.warranty_months !== 0) {
    summaries.push({ key: "base", label: WARRANTY_LABELS.base, end: null, status: "unknown" });
  }
  for (const key of OPTIONAL_WARRANTY_KEYS) {
    const value = readCommercialTerm(item, key);
    if (value.state === "absent") continue;
    const end = value.state === "recorded" ? commercialExpiry(value.term) : null;
    const state = commercialStatus(value, today);
    const display: WarrantySummaryStatus =
      state === "dated_active" && end ? status(end, today) :
      state === "expired" ? "expired" : state === "future" ? "future" :
      state === "lifetime_declared" ? "lifetime" : "unknown";
    summaries.push({ key, label: WARRANTY_LABELS[key], end, status: display });
  }
  return summaries;
}

/** Do not schedule a new contract's reminder before its declared start.
 * Preserve the historical scheduling convention for legacy entries and legal coverage. */
export function warrantyReminderDate(item: WarrantyItem, warranty: Warranty, lead: AlertKey): string | null {
  const date = alertDate(warranty.end, lead);
  if (warranty.key !== "base") {
    const value = readCommercialTerm(item, warranty.key);
    if (value.state === "recorded" && value.source === "custom" && value.term.startDate && date < value.term.startDate) return null;
  }
  return date;
}

export type AlertMode = "standard" | "renforcees" | "personnalisees" | "aucune";
export const ALERT_PRESETS: Record<"standard" | "renforcees" | "aucune", AlertKey[]> = {
  standard: ["1m", "1w"],
  renforcees: ["6m", "3m", "1m", "1w"],
  aucune: [],
};
export function alertModeOf(keys: AlertKey[]): AlertMode {
  const s = [...keys].sort().join(",");
  for (const m of ["standard", "renforcees", "aucune"] as const) if ([...ALERT_PRESETS[m]].sort().join(",") === s) return m;
  return "personnalisees";
}

/** Explicit [] means no reminders; old records without a setting retain standard reminders. */
export function selectedAlertKeys(value: unknown): AlertKey[] {
  if (value == null) return [...ALERT_PRESETS.standard];
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((key): key is AlertKey => ALERT_OPTIONS.some((option) => option.key === key)))];
}

/** No first-year reminder for disabled alerts, unknown/no legal coverage, or a duplicate end date. */
export function firstYearReminderForItem(item: WarrantyItem & { alerts?: unknown }): string | null {
  if (!(item.warranty_months > 12) || selectedAlertKeys(item.alerts).length === 0) return null;
  const start = warrantyDetail(item, "base").start_date || item.purchase_date;
  if (!isCivilDate(start) || !baseWarrantyEnd(item) || repairHistoryNeedsReview(item.repairs)) return null;
  return firstYearReminder(start);
}
