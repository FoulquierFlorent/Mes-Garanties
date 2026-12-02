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
