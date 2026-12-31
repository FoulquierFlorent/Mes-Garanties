/** Only send a validated ISBN, never receipt contents or personal information. */
export function isbnCoverUrl(reference: string): string | undefined {
  const isbn = reference.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(isbn)) {
    const sum = [...isbn].reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 3 : 1), 0);
    if (sum % 10 !== 0) return undefined;
  } else if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((n, digit, i) => n + (digit === "X" ? 10 : Number(digit)) * (10 - i), 0);
    if (sum % 11 !== 0) return undefined;
  } else return undefined;
  return `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
}

/** Validate printed EAN/UPC codes; never search with invoice IDs or personal text. */
export function validProductBarcode(reference: string): string | undefined {
  const code = reference.replace(/[\s-]/g, "");
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code) || /^0+$/.test(code)) return undefined;
  const sum = [...code].reverse().reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0 ? code : undefined;
}

export type ProductPhotoMatch = { name: string; brand: string; imageUrl: string; sourceUrl: string };

/** Accept only the requested barcode and images from the known public image service. */
export function readProductPhotoMatch(raw: unknown, barcode: string): ProductPhotoMatch | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const data = raw as { status?: number; product?: Record<string, unknown> };
  const p = data.product;
  if (data.status !== 1 || !p || p["code"] !== barcode) return undefined;
  const name = typeof p["product_name"] === "string" ? p["product_name"].trim().slice(0, 180) : "";
  const brand = typeof p["brands"] === "string" ? p["brands"].trim().slice(0, 100) : "";
  if (!name || typeof p["image_front_url"] !== "string") return undefined;
  try {
    const url = new URL(p["image_front_url"]);
    if (url.protocol !== "https:" || !["images.openfoodfacts.org","images.openproductsfacts.org"].includes(url.hostname) || url.username || url.password || url.port || !url.pathname.startsWith("/images/products/")) return undefined;
    return {name, brand, imageUrl:url.href, sourceUrl:"https://world.openproductsfacts.org/product/" + barcode};
  } catch { return undefined; }
}

/** Search only a confirmed brand/model, not a document or an arbitrary description. */
export function productModelQuery(brand: string, model: string): {brand:string;model:string;query:string} | undefined {
  brand = brand.trim(); model = model.trim();
  const valid = (s: string) => s.length <= 80 && /^[\p{L}\p{N} ._+/'’()\-]+$/u.test(s) && /\p{L}/u.test(s);
  if (!valid(brand) || !valid(model) || brand.length < 2 || model.length < 2 || !/\d/.test(model)) return undefined;
  return {brand,model,query:brand + " " + model};
}
const normalizePhotoTerm = (s:string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
/** A model search may return several variants. Never pick an approximate or ambiguous match. */
export function readModelPhotoMatch(raw:unknown,brand:string,model:string): ProductPhotoMatch | undefined {
  if (!productModelQuery(brand,model) || !raw || typeof raw !== "object") return undefined;
  const rows = (raw as {products?:unknown}).products;
  if (!Array.isArray(rows)) return undefined;
  const matches = new Map<string,ProductPhotoMatch>();
  for (const p of rows.slice(0,20)) {
    if (!p || typeof p !== "object" || typeof p.code !== "string" || !validProductBarcode(p.code)) continue;
    const candidate = readProductPhotoMatch({status:1,product:p},p.code);
    if (!candidate) continue;
    const brands = candidate.brand.split(",").map(normalizePhotoTerm);
    if (!brands.includes(normalizePhotoTerm(brand))) continue;
    const modelName = normalizePhotoTerm(model);
    const name = normalizePhotoTerm(candidate.name);
    const brandName = normalizePhotoTerm(brand);
    // Exact catalog title (with or without brand), not a substring of a different version.
    if (name !== modelName && name !== brandName + " " + modelName && name !== modelName + " " + brandName) continue;
    matches.set(p.code,candidate);
  }
  return matches.size === 1 ? [...matches.values()][0] : undefined;
}

// Keep merchant identifiers local. They are not manufacturer model numbers.
const verifiedModels = [
  {
    brand: "Braun", model: "AIO3565", asin: "B0DQWFPGX9",
    name: "Tondeuse tout-en-un Series 3 AIO3565",
    sourceUrl: "https://fr.braun.com/fr-fr/male-grooming/stylers-and-trimmers/all-in-one-trimmers/all-in-one-series-3-aio3565",
    imageUrl: "https://images.ctfassets.net/ezxmov85cyn1/227s2dCqd8LSiZeTgJLDFv/841f39752457fddf810301a97a6d0108/Braun_AIO3565_EU_SecondaryImage05_111743294.jpeg",
  },
];

export function verifiedModelPhoto(brand: string, model: string) {
  return verifiedModels.find(p => normalizePhotoTerm(p.brand) === normalizePhotoTerm(brand)
    && p.model === model.trim().toUpperCase());
}

type Identity = Partial<Record<"brand" | "model" | "product_reference" | "name" | "serial_number" |
  "order_number" | "invoice_number" | "purchase_order_number", string>>;

export function scanPhotoIdentity(fields: Identity) {
  const clean = (s = "") => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const privateIds = [fields.serial_number, fields.order_number, fields.invoice_number, fields.purchase_order_number]
    .map(clean).filter(Boolean);
  const safe = (s: string) => !privateIds.includes(clean(s));
  const ref = fields.product_reference?.trim() ?? "";
  const reference = !/^0+$/.test(clean(ref)) && safe(ref) && (validProductBarcode(ref) || isbnCoverUrl(ref)) ? ref : "";
  const brand = fields.brand?.trim() ?? "";
  const explicit = fields.model?.trim() ?? "";
  const asin = ref.toUpperCase().replace(/^BO/, "B0");
  const known = safe(ref) && verifiedModels.find(p => p.asin === asin && normalizePhotoTerm(p.brand) === normalizePhotoTerm(brand));
  const validModel = (s: string) => safe(s) && !/^(?:B[0O][A-Z0-9]{8}$|CMD|ORD|INV|FAC|SN[-_]|SERIAL)/i.test(s)
    && !!productModelQuery(brand,s);
  const modelToken = (s: string) => /^(?=[A-Z0-9-]{4,24}$)(?=.*\d.*\d)[A-Z]{1,6}-?\d[A-Z0-9-]*$/i.test(s) && validModel(s);
  // Only a unique model-like token from the product title, never free-form OCR text.
  const tokens = [...new Set((fields.name ?? "").split(/[\s,;()]+/).filter(modelToken))];
  const inferred = tokens.length === 1 ? tokens[0] : undefined;
  let model = "";
  if (explicit) model = validModel(explicit) && (!known || clean(explicit) === known.model) ? explicit : "";
  else if (known && !reference) model = tokens.every(t => clean(t) === known.model) ? known.model : "";
  else if (inferred) model = inferred;
  else if (!reference && !tokens.length && modelToken(ref)) model = ref;
  return { reference, brand, model };
}
