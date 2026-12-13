import { adjustedLegalEnd, parseRepairs } from "@/lib/repairs";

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

function parse(d: string) {
  const [y = 0, m = 1, day = 1] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function toISO(d: Date) {
  return d.toISOString().slice(0, 10);
}

function addMonths(d: Date, months: number) {
  const r = new Date(d);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + months);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

export function warrantyEnd(purchaseDate: string, months: number): string {
  return toISO(addMonths(parse(purchaseDate), months));
}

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

/** Garanties facultatives, exprimées en années entières. */
export const OPTIONAL_WARRANTY_KEYS = ["store", "brand", "constructor", "extension", "repair"] as const;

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
  if (item.warranty_months <= 0) return null;
  return warrantyEnd(warrantyDetail(item, "base").start_date || item.purchase_date, item.warranty_months);
}

export function itemWarranties(item: WarrantyItem): Warranty[] {
  const warranties: Warranty[] = [];
  const baseEnd = baseWarrantyEnd(item);
  if (baseEnd) warranties.push({ key: "base", label: WARRANTY_LABELS.base, end: adjustedLegalEnd(baseEnd, parseRepairs(item.repairs)) ?? baseEnd });
  const optional: [WarrantyKey, number | null | undefined][] = [
    ["store", item.store_warranty_years],
    ["brand", item.brand_warranty_years],
    ["constructor", item.constructor_warranty_years],
    ["extension", item.extension_warranty_years],
    ["repair", item.repair_warranty_years],
  ];
  for (const [key, years] of optional) {
    if (years) warranties.push({ key, label: WARRANTY_LABELS[key], end: warrantyEnd(warrantyDetail(item, key).start_date || item.purchase_date, years * 12) });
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start))) return null;
  return firstYearReminder(start);
}
