import { isReceiptProductName, type ScanFields } from "@/lib/scan";

/** Nettoie la réponse de l'IA : ne garde que des valeurs plausibles, au bon format. */
export function sanitizeAiReceipt(raw: unknown, categories: string[]): ScanFields {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const date = (v: unknown) => {
    const s = str(v, 10);
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
    const d = new Date(`${s}T00:00:00Z`);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && d.getUTCFullYear() >= 1990 ? s : undefined;
  };
  const n = typeof r["price"] === "number" ? r["price"] : Number(String(r["price"] ?? "").replace(",", "."));
  const price = Number.isFinite(n) && n > 0 && n < 1_000_000 ? n.toFixed(2) : undefined;
  const cat = str(r["category"]);
  const name = str(r["name"]);
  const years = (v: unknown) => {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,2}$/.test(v) ? Number(v) : NaN;
    return Number.isInteger(n) && n >= 1 && n <= 20 ? String(n) : undefined;
  };
  const condition = str(r["condition"]);
  const out: Record<keyof ScanFields, string | undefined> = {
    name: name && isReceiptProductName(name) ? name : undefined,
    brand: str(r["brand"], 60),
    store: str(r["store"], 80),
    purchase_date: date(r["purchase_date"]),
    order_number: str(r["order_number"], 60),
    invoice_number: str(r["invoice_number"], 60),
    purchase_order_number: str(r["purchase_order_number"], 60),
    order_date: date(r["order_date"]),
    price,
    category: cat && categories.includes(cat) ? cat : undefined,
    model: str(r["model"], 100),
    product_reference: str(r["product_reference"], 100),
    serial_number: str(r["serial_number"], 100),
    condition: condition && ["neuf", "occasion", "reconditionne"].includes(condition) ? condition : undefined,
    store_warranty_years: years(r["store_warranty_years"]),
    brand_warranty_years: years(r["brand_warranty_years"]),
    constructor_warranty_years: years(r["constructor_warranty_years"]),
    extension_warranty_years: years(r["extension_warranty_years"]),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as ScanFields;
}

/** Keep explicit document metadata, even if the remote reader selects a different product. */
export function mergeReceiptFields(local: ScanFields, remote: ScanFields): ScanFields {
  const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const a = norm(local.name ?? ""), b = norm(remote.name ?? "");
  const same = !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 8 && (a.includes(b) || b.includes(a))));
  const documentKeys = ["store", "purchase_date", "order_number", "invoice_number", "purchase_order_number", "order_date"] as const;
  const shared: ScanFields = {};
  for (const key of documentKeys) {
    const value = local[key] ?? remote[key];
    if (value) shared[key] = value;
  }
  const combined: ScanFields = remote.name ? { ...(same ? local : {}), ...remote, ...shared } : { ...local, ...shared };
  const id = combined.invoice_number ?? combined.purchase_order_number ?? combined.order_number;
  if (id) combined.order_number = id;
  return combined;
}
