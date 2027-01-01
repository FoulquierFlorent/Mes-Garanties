import { inferProductCategory } from "@/lib/item-categories";
import { isbnCoverUrl, validProductBarcode } from "@/lib/product-photo";

/** Lecture et interprétation d'un justificatif (ticket de caisse, facture, capture d'écran). */

export type ScanFields = {
  name?: string;
  brand?: string;
  store?: string;
  purchase_date?: string;
  order_number?: string;
  invoice_number?: string;
  purchase_order_number?: string;
  order_date?: string;
  category?: string;
  price?: string;
  model?: string;
  product_reference?: string;
  serial_number?: string;
  condition?: "neuf" | "occasion" | "reconditionne";
  store_warranty_years?: string;
  brand_warranty_years?: string;
  constructor_warranty_years?: string;
  extension_warranty_years?: string;
};

/** Compare sans accents ni majuscules : l'OCR en perd souvent. */
function fold(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const STORES = [
  "Allopneus", "MODYF", "Carrefour", "Leclerc", "E.Leclerc", "Intermarché", "Auchan", "Monoprix", "Boulanger", "Darty",
  "Fnac", "IKEA", "Decathlon", "Leroy Merlin", "Castorama", "Conforama", "BUT", "Amazon", "Cora",
  "Système U", "Hypermarché", "Supermarché", "Magasin",
];

// Match a merchant heading, never a substring in a customer name or address.
const merchantNames = STORES.filter(name => !["E.Leclerc", "Hypermarché", "Supermarché", "Magasin"].includes(name));
function merchantAtStart(line: string) {
  const name = line.replace(/^wurth\s+(?=modyf\b)/, "").replace(/^e\s*[.-]?\s*leclerc\b/, "leclerc");
  return merchantNames.find(store => {
    const key = fold(store);
    return name.startsWith(key) && !/[a-z0-9]/.test(name.charAt(key.length));
  });
}

function receiptStore(lines: string[]): string | undefined {
  const normalized = lines.map(fold);
  const sellers = new Set<string>();
  const headings = new Set<string>();
  for (const [index, line] of normalized.entries()) {
    const seller = line.match(/(?:\b(?:vendu(?:e)? par|sold by)\b|^vendeur\b)\s*[:-]?\s*(.*)$/);
    if (seller) {
      // A third-party seller takes precedence over the marketplace.
      const store = merchantAtStart(seller[1] || normalized[index + 1] || "");
      if (!store) return undefined;
      sellers.add(store);
      continue;
    }
    const heading = line.replace(/^(?:facture|magasin|enseigne|hypermarche|supermarche)\b[\s:-]+/, "")
      .replace(/^(?:https?:\/\/)?www\./, "");
    const store = merchantAtStart(heading);
    if (store && (index < 8 || heading === fold(store) || /^amazon(?:\.fr| eu\b)/.test(heading))) {
      headings.add(store);
    }
  }
  if (sellers.size) return sellers.size === 1 ? [...sellers][0] : undefined;
  if (headings.size) return headings.size === 1 ? [...headings][0] : undefined;
  // Require independent order and catalogue clues if the header was cropped.
  const text = normalized.join("\n");
  if (/\b(?:commande|order)\b[^\n]{0,20}\b\d{3}-\d{7}-\d{7}\b/.test(text) &&
      /\basin\s*[:#-]?\s*b0[a-z0-9]{8}\b/.test(text)) return "Amazon";
  return undefined;
}

const BRANDS = [
  "Panini Comics", "Würth MODYF", "Kumho", "Tineco", "Roborock", "Dreame", "Samsung", "Apple", "Sony", "LG", "Bosch", "Siemens", "Dyson", "Miele", "Philips", "Nike",
  "Adidas", "Hoka", "Decathlon", "Rockrider", "Quechua", "Chicco", "Britax", "Lego", "HP", "Canon",
  "Nikon", "NordicTrack", "Garmin", "JBL", "Herman Miller", "Maisons du Monde", "Patagonia",
  "Herschel", "Fossil", "Ray-Ban", "De'Longhi", "Whirlpool", "Panasonic", "Toshiba", "Electrolux",
  "Braun", "Rowenta", "Senya", "Severin", "Sauter", "Cristal", "Columbia", "Eric Bompard", "Sandro",
  "Moulinex", "Tefal", "Seb", "Krups", "KitchenAid", "Vorwerk", "Shark", "Bissell", "Ninja", "Smeg",
  "Liebherr", "Beko", "Brandt", "Candy", "Haier", "Hisense", "Xiaomi", "Lenovo", "Asus", "Acer",
  "Dell", "Microsoft", "Nintendo", "Bose", "Sonos", "Marshall", "Sennheiser", "Logitech", "GoPro",
  "DJI", "Makita", "DeWalt", "Ryobi", "Einhell", "Kärcher", "Stihl", "Weber", "Stokke", "Cybex", "Bugaboo",
];

const CATEGORY_HINTS: Array<[string, string[]]> = [
  ["Électronique", ["smartphone", "telephone", "mobile", "casque", "ecouteur", "ecran", "ordinateur", "portable", "tablette", "televiseur", "television", "tv ", "appareil photo", "enceinte", "montre connectee", "imprimante", "console", "lecteur"]],
  ["Électroménager", ["bouilloire", "grille-pain", "grille pain", "lave-linge", "lave linge", "lave-vaisselle", "lave vaisselle", "refrigerateur", "congelateur", "aspirateur", "seche-linge", "seche linge", "micro-ondes", "micro ondes", "cafetiere", "machine a cafe", "four ", "plaque", "climatisation", "climatiseur", "fer a repasser", "aspirateur"]],
  ["Meuble", ["canape", "fauteuil", "table", "chaise", "bureau", "lit ", "matelas", "bibliotheque", "armoire", "commode", "meuble", "etagere", "chevet"]],
  ["Sport", ["velo", "velo electrique", "tapis de course", "haltere", "halteres", "rameur", "yoga", "tapis de sol", "raquette", "skateboard", "roller"]],
  ["Enfant", ["poussette", "siege auto", "lit bebe", "chaise haute", "trotinette", "tricycle", "doudou", "lange", "porte-bebe"]],
  ["Jeux", ["jeu de societe", "jeu de cartes", "puzzle", "lego", "playstation", "xbox", "switch", "console", "jouet", "construction", "filde"]],
  ["Accessoires", ["sac a dos", "sac ", "portefeuille", "lunettes", "montre", "parapluie", "ceinture", "etagere cle", "coque"]],
  ["Vêtements", ["veste", "pull", "manteau", "pantalon", "jean", "chaussure", "sneaker", "basket", "t-shirt", "t shirt", "polo", "short", "pyjama", "casquette"]],
  ["Bricolage", ["visseuse", "perceuse", "scie", "marteau", "ponceuse", "poste a souder", "banc de scie", "outillage", "clipso", "peinture", "visserie"]],
];

/** Reject administrative dates and invalid calendar days. Prefer explicitly labelled purchase dates. */
function findDate(text: string): string | undefined {
  const candidates: { value: string; score: number }[] = [];
  // A date on the next line belongs to its explicit document label.
  text = text.replace(/((?:date de (?:la )?(?:commande|facture)|commande\s*:[^\r\n]+|facture(?:\/invoice)?\s*:[^\r\n]+))[ \t]*\r?\n[ \t]*(?:du\s*:\s*)?(?=\d)/gi, "$1 ");

  for (const line of text.split(/\r?\n/)) {
    const normalized = fold(line);
    if (/\b(?:expiration|echeance|fin de garantie|date de naissance|immatriculation|rcs|siret|conditions generales|livraison estimee|livraison prevue|date d['’]expedition|bon de livraison)\b/.test(normalized) || (/\bdate de livraison\b/.test(normalized) && !/\bdate de (?:la )?facture\b/.test(normalized))) continue;
    const score = /\b(?:date d['’ ]achat|achete le|date de vente|date de (?:la )?commande|commande\s*:|commande\s+[a-z0-9]+\s+du|passee le|passe le)\b/.test(normalized) || /\bcommande\s*:/.test(normalized) ? 4 :
      /\b(?:date de (?:la )?facture|facture du|facture le|date facture|facture\s+[a-z0-9][a-z0-9 ./-]*\s+du)\b/.test(normalized) ? 3 :
      /\b(?:date de (?:la )?commande|commande du|commande le|passee le|facture|ticket|date|le)\b/.test(normalized) ? 2 : 1;
    const months = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
    for (const m of normalized.matchAll(/\b(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+(\d{4})\b/g)) {
      const monthName = m[2];
      if (!monthName) continue;
      const year = Number(m[3]), month = months.indexOf(monthName) + 1, day = Number(m[1]);
      if (year < 1990 || year > 2100 || day < 1 || day > 31) continue;
      const iso = [String(year), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
      if (new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === iso) candidates.push({ value: iso, score });
    }
    const matches = line.matchAll(/(?:^|[^\w/-])(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2}))(?![\w/-])/g);
    for (const m of matches) {
      let year = Number(m[1] ?? m[6]);
      if (year < 100) year += 2000;
      const month = Number(m[2] ?? m[5]), day = Number(m[3] ?? m[4]);
      if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) continue;
      const iso = [String(year), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
      const date = new Date(Date.UTC(year, month - 1, day));
      if (date.toISOString().slice(0, 10) !== iso) continue;
      candidates.push({ value: iso, score });
    }
  }
  const highest = Math.max(0, ...candidates.map(c => c.score));
  const values = [...new Set(candidates.filter(c => c.score === highest).map(c => c.value))];
  return values.length === 1 ? values[0] : undefined;
}

/** Ligne qui annonce un numéro : facture, commande, ticket… */
const ORDER_KEYWORD = /facture|commande|ticket|order|invoice|re[çc]episs?/i;
/** Numéro collé derrière son libellé ("n° 004512", "n FA-2025-0187", "ref 45218"). */
const ORDER_LABELED = /\b(?:n[°ºo#]?|num[ée]ro|no|ref[ée]rence|ref)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,24})/i;

/** Une référence contient un chiffre et n'est pas une date. */
function isReference(v: string) {
  return (
    /\d/.test(v) &&
    !/^\d{1,4}[/\-.]\d{1,2}[/\-.]\d{2,4}$/.test(v) &&
    !/^\d{4}-\d{2}-\d{2}$/.test(v)
  );
}

/** Candidats d'une ligne, du plus fiable au moins fiable. Les montants ("349", "2 499,00") sont écartés. */
function referenceCandidates(line: string): string[] {
  const out: string[] = [];
  const labeled = line.match(ORDER_LABELED);
  if (labeled?.[1]) out.push(labeled[1]);
  for (const raw of line.match(/[A-Za-z0-9][A-Za-z0-9\-/_.]{2,24}/g) ?? []) {
    const v = raw.replace(/[.\-/_]+$/, "");
    if (v.length >= 3 && (/[A-Za-z]/.test(v) || /[-/]/.test(v))) out.push(v);
  }
  return [...new Set(out)].filter(isReference);
}

/** Numéro de facture, de commande ou de ticket repéré sur son libellé, ou juste en dessous. */
/** Extract separately labelled identifiers without confusing customer or delivery numbers. */
export function findDocumentIdentifiers(text: string): { invoice?: string; order?: string } {
  const result: { invoice?: string; order?: string } = {};
  const invoiceHeader = text.match(/^\s*FACTURE\s+([A-Z]\d+[ \t]+[A-Z0-9]+[-/][A-Z0-9/-]+)\s+du\b/im);
  const invoices = [...text.matchAll(/^[ \t]*(?:(?:n[°ºo.]|num[ée]ro)\s*(?:de\s+(?:la\s+)?)?facture|facture(?:\/invoice)?\s*(?:n[°ºo.]|num[ée]ro)?)[ \t]*:?[ \t]*(?:\r?\n[ \t]*)?([A-Z0-9][A-Z0-9._/-]{2,39})(?=\s|$)/gim)].map(m => m[1]).filter((v): v is string => !!v && isReference(v) && !/^\d+[.,]\d{2}$/.test(v));
  const orders = [...text.matchAll(/^[ \t]*(?:(?:notre|votre)\s+)?(?:(?:n[°ºo.]|num[ée]ro)\s*(?:de\s+)?commande|commande\s*(?:n[°ºo.]|#)?)[ \t]*[:#]?[ \t]*(?:\r?\n[ \t]*)?([A-Z0-9][A-Z0-9._/-]{2,39})(?=\s|$)/gim)].map(m => m[1]).filter((v): v is string => !!v && isReference(v) && !/^\d+[.,]\d{2}$/.test(v));
  const uniqueInvoices = [...new Set(invoices)];
  const uniqueOrders = [...new Set(orders)];
  if (invoiceHeader?.[1]) result.invoice = invoiceHeader[1].replace(/[ \t]+/g, " ");
  else if (uniqueInvoices.length === 1 && uniqueInvoices[0]) result.invoice = uniqueInvoices[0];
  if (uniqueOrders.length === 1 && uniqueOrders[0]) result.order = uniqueOrders[0];
  return result;
}

export function findOrderNumber(text: string): string | undefined {
  // Prefer a clearly labelled invoice identifier over a different order identifier.
  const invoice = text.match(/^\s*(?:(?:n[°ºo.]|num[ée]ro)\s*(?:de\s+(?:la\s+)?)?facture|facture(?:\/invoice)?\s*(?:n[°ºo.]|num[ée]ro)?)[ \t]*:[ \t]*([A-Z0-9][A-Z0-9._/-]{2,39})(?=\s|$)/im);
  if (invoice?.[1] && isReference(invoice[1]) && !/^\d+[.,]\d{2}$/.test(invoice[1])) return invoice[1];

  // Explicit document labels also support bare numeric IDs and labels split by OCR.
  const explicit = /(?:^|\n)\s*(?:(?:n[°ºo.]|numéro|numero|no\.?)\s*(?:de\s+(?:la\s+)?)?(?:facture|commande)|(?:facture|commande|invoice|order)\s*(?:n[°ºo.]|numéro|numero|no\.?|number|#)?)[ \t]*[:#]?[ \t]*(?:\r?\n[ \t]*)?([A-Z0-9][A-Z0-9._/-]{2,39})(?=\s|$)/gi;
  const inlineOrder = text.match(/\b(?:votre\s+)?commande\s*(?:n[°ºo.]|#)\s*[: ]?\s*([A-Z0-9][A-Z0-9._/-]{2,39})\b/i);
  const invoiceHeader = text.match(/^\s*FACTURE\s+([A-Z]\d+[ \t]+[A-Z0-9]+[-/][A-Z0-9/-]+)\s+du\b/im);
  if (invoiceHeader?.[1]) return invoiceHeader[1].replace(/[ \t]+/g, " ");

  const matches = [...text.matchAll(explicit)].map(m => m[1]!).filter(v => isReference(v) && !/^\d+[.,]\d{2}$/.test(v));
  const unique = [...new Set(matches)];
  if (unique.length === 1) return unique[0];
  if (inlineOrder?.[1] && isReference(inlineOrder[1])) return inlineOrder[1];

  const lines = text.split(/\r?\n/);
  const passes = [/facture|invoice/i, ORDER_KEYWORD];
  for (const pattern of passes) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!pattern.test(line)) continue;
      const found =
        referenceCandidates(line)[0] ??
        (i + 1 < lines.length ? referenceCandidates(lines[i + 1] ?? "")[0] : undefined);
      if (found) return found;
    }
  }
  return undefined;
}

// Ne retirer les espaces de groupement que dans un montant complet. Les PDF et
// Intl fr-FR emploient notamment l'espace fine insécable (U+202F).
const RECEIPT_AMOUNT =
  /(?:^|[^\w.,/-])((?:\d{1,3}(?:[ .\u00a0\u202f\u2009]\d{3})+|\d+)[,.]\d{2})(?!\d|[.,/]\d)/g;
function decimalAmount(value: string) {
  return value.slice(0, -3).replace(/[ .\u00a0\u202f\u2009]/g, "") + "." + value.slice(-2);
}

function pricedProduct(line: string) {
  const amounts = [...line.matchAll(RECEIPT_AMOUNT)];
  const match = amounts[0];
  if (!match?.[1] || amounts.length !== 1 || !/^\s/.test(match[0])) return;
  // Sur une ligne d’article, « iPhone 15 999,00 € » est ambigu. Le total
  // explicitement libellé reste lisible même avec des espaces ordinaires.
  if (match[1].includes(" ")) return;
  const suffix = line.slice(match.index + match[0].length).trim();
  if (suffix && !/^(?:€|eur(?:os)?)$/i.test(suffix)) return;
  return { name: line.slice(0, match.index).trim(), price: decimalAmount(match[1]) };
}

/** Montant total du ticket ("TOTAL 349,99 €", "Net à payer : 1 299,00"). */
export function findTotal(text: string): string | undefined {
  const candidates: { value: string; score: number }[] = [];
  const lines = text.split(/\r?\n/);
  const amounts = (line: string) =>
    [...line.replace(/\b(EUR|total)(?=\d)/gi, "$1 ").matchAll(RECEIPT_AMOUNT)].flatMap((m) =>
      m[1] ? [decimalAmount(m[1])] : [],
    );
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "", n = fold(line);
    if (!/total|net\s*a\s*payer|montant|a\s*payer/i.test(n) || /sous[- ]?total|ecopart|eco-participation|frais de port|livraison|remise|reduction/i.test(n)) continue;
    if (/[$£¥]|\b(?:USD|GBP|CHF|CAD|JPY|CNY|AUD)(?![a-z])|(?:^|[\s:=])[-−]\s*\d/i.test(line)) continue;
    const explicit = /total\s*(?:general\s*)?t\.?t\.?c\.?|net\s*a\s*payer|montant\s*ttc|total\s*a\s*payer/i.test(n);
    const afterLabel = line.match(/(?:total\s*ttc|net\s*[àa]\s*payer|montant\s*ttc|total\s*[àa]\s*payer)\s*[:=]?\s*(.*)$/i)?.[1];
    let values = amounts(afterLabel ?? line);
    // A total label followed by an isolated amount on the next line is common in PDFs.
    const next = lines[i + 1] ?? "";
    if (!values.length && explicit && /^\s*[\d .,\u00a0\u202f\u2009]+\s*(?:€|EUR)?\s*$/i.test(next))
      values = amounts(next);
    if (values.length !== 1 || (!explicit && /\btva\b|\bht\b/.test(n))) continue;
    const value = values[0];
    if (value && Number(value) > 0) candidates.push({value, score: explicit ? 3 : /total/i.test(n) ? 2 : 1});
  }
  const score = Math.max(0, ...candidates.map(c => c.score));
  const values = [...new Set(candidates.filter(c => c.score === score).map(c => c.value))];
  return values.length === 1 ? values[0] : undefined;
}

/** Keeps detected product titles concise without losing brand or model. */
export function shortenProductTitle(name: string, maxLength = 65): string {
  const normalized = name.replace(/\s+/g, " ").trim().replace(/\s+\d+\s+HT\b.*$/i, "").trim();
  // Remove explicit commercial suffixes, not model numbers or technical specifications.
  const suffix = normalized.search(/\s+(?:[-–—|,]\s*)?(?:livraison (?:gratuite|offerte|incluse)|offre promotionnelle|promotion exceptionnelle|garantie (?:commerciale |constructeur )?(?:de )?\d+\s*(?:ans?|mois)|prix TTC|vendu et expédié par)\b/i);
  const clean = suffix >= 4 ? normalized.slice(0, suffix).replace(/[\s,|–—-]+$/, "") : normalized;
  if (clean.length <= maxLength) return clean;
  const withoutParens = clean.replace(/\s*\([^)]{4,}\)/g, "").replace(/\s{2,}/g, " ").trim();
  const base = withoutParens.length >= 12 ? withoutParens : clean;
  if (base.length <= maxLength) return base;
  const sep = base.search(/\s[-–—|,]\s|,\s/);
  if (sep >= 18 && sep <= maxLength) return base.slice(0, sep).trim();
  const cut = base.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace >= 18 ? cut.slice(0, lastSpace) : cut).trim();
}

/** Reject headings, payment lines and contact/marketing copy, not product words alone. */
export function isReceiptProductName(line: string): boolean {
  const n = fold(line).trim();
  return n.length >= 3 && n.length <= 160 && /[a-z]/.test(n) &&
    !/^(?:par telephone|par email|par e-mail|dans votre espace|avec (?:l['’]app|vous)|service apres[- ]vente|suivi de commande|vos (?:factures|achats)|donnez votre avis|merci|total\b|sous[- ]total|net a payer|montant|tva\b|reglement|carte bancaire|facture\b|ticket\b|date\b|garantie\b|extension de garantie|modele\s*[:=]|reference (?:produit|article)|numero de serie|etat\s*:|reference de l['’]achat|encaisse au nom|systeme d['’]encaissement|conditions generales|adresse\b|contact\b|tel[.: ]|rcs\b|siret\b|au capital)/.test(n) &&
    !/\b(?:service apres[- ]vente|suivi de commande|donnez votre avis|boulanger avec vous|par telephone au|depuis la france)\b/.test(n);
}

/** Clean price suffixes without deleting product model numbers. */
function cleanLine(line: string) {
  const clean = line.replace(/[*#=]/g, " ");
  return (pricedProduct(clean)?.name ?? clean).replace(/\s{2,}/g, " ").trim();
}

/** Only labelled fields; never treat an invoice or payment number as a product reference. */
function explicitReceiptDetails(lines: string[]): ScanFields {
  const out: ScanFields = {};
  const labels = [
    ["model", /^(?:modele|model)\s*[:=]\s*/],
    ["product_reference", /^(?:reference (?:produit|article)|ref\.? (?:produit|article)|code article|sku|asin|ean|gtin)\s*[:=]\s*/],
    ["serial_number", /^(?:numero de serie|n[°o] de serie|n[°o] serie|serial number|s\/n|sn)\s*[:=]\s*/],
  ] as const;
  const warrantyLabels = [
    ["store_warranty_years", /^(?:garantie magasin|garantie vendeur)\s*[: ]/],
    ["brand_warranty_years", /^garantie (?:de )?marque\s*[: ]/],
    ["constructor_warranty_years", /^garantie (?:du )?(?:constructeur|fabricant)\s*[: ]/],
    ["extension_warranty_years", /^extension de garantie\s*[: ]/],
  ] as const;
  for (const [key, pattern] of labels) {
    const values = [...new Set(lines.filter(line => pattern.test(fold(line))).map(line => line.slice(line.search(/[:=]/) + 1).trim()).filter(v => v.length > 0 && v.length <= 100))];
    const first = values[0];
    if (values.length === 1 && first) out[key] = first;
  }
  for (const [key, pattern] of warrantyLabels) {
    const values = [...new Set(lines.filter(line => pattern.test(fold(line))).map(line => {
      const n = fold(line);
      if (/\b(?:offre|jusqu|option|possibilite|non souscrite|a partir|en sus)\b/.test(n)) return undefined;
      const duration = n.match(/(\d{1,2})\s*(ans?|annees?|mois)\b/);
      if (!duration) return undefined;
      const years = Number(duration[1]) / (duration[2] === "mois" ? 12 : 1);
      return Number.isInteger(years) && years >= 1 && years <= 20 ? String(years) : undefined;
    }).filter(Boolean))];
    const first = values[0];
    if (values.length === 1 && first) out[key] = first;
  }
  const conditions = [...new Set(lines.map(line => fold(line).match(/^(?:etat(?: du produit)?|condition)\s*:\s*(neuf|occasion|reconditionne)\b/)?.[1]).filter(Boolean))];
  const firstCondition = conditions[0];
  if (conditions.length === 1 && firstCondition) out.condition = firstCondition as NonNullable<ScanFields["condition"]>;
  return out;
}

// A till may print a GTIN at the start of the product row or after its label.
// Do not look for bare numbers anywhere else on the document.
function productRowCode(name: string) {
  const match = name.match(/^(?:\s*)(\d{13}|\d{12}|\d{14})\s+|\b(?:EAN(?:-13)?|GTIN|UPC|code[- ]barres)\s*[:=]?\s*(\d{8,14})\b/i);
  return validProductBarcode(match?.[1] ?? match?.[2] ?? "");
}

// A recognized layout with no safe rows must not fall through to the amount paid.
function thermalItems(text: string, corroboration?: string): ScanFields[] | undefined {
  const normalized = fold(text);
  const toyStore = /s[mnu]yths\s+toys|s[mn]ythstoys\b/.test(normalized);
  const exchange = /retour de marchandise|motif\s*:\s*retour/.test(normalized)
    && (toyStore || /\/\s*ean\s+\d{4,14}\b/.test(normalized));
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const start = lines.findIndex(s => /\btotal\s+ali[mn]ent/i.test(s));
  const end = lines.findIndex(s => /\btotal\s+non[- ]*ali[mn]ent/i.test(s));
  if (!exchange && end < 0) {
    // Don't give the basket total to a single noisy product candidate.
    const damaged = lines.some(line => /[|¦]\s*\d+[.,]\d{2,}|\d+[.,]\d{3}\s+[a-z]{1,2}\b/i.test(line)
      && inferProductCategory(line));
    const till = /description\s+[oq]te\s*[x×]\s*p\.?u|\bmarket\b|\bcarrefour\b/.test(normalized);
    const basket = /\b(?:[2-9]|\d{2,})\s*articles?\b|\bnon[- ]*ali[mn]ent/.test(normalized);
    if (start >= 0 || damaged || (till && basket)) return [];
    return;
  }
  const purchase_date = findDate(text);
  // Only a clearly labelled ticket identifier belongs to the whole basket.
  const ticketIds = new Set(lines.flatMap(line => {
    const id = line.match(/^(?:n[°ºo.]\s*(?:fiscal\s+)?(?:du\s+|de\s+)?ticket|ticket\s*n[°ºo.])\s*[:#]?\s*([a-z0-9-]{3,30})$/i)?.[1];
    return id && isReference(id) ? [id] : [];
  }));
  const ticket = ticketIds.size === 1 ? { order_number: [...ticketIds][0]! } : {};
  const items: ScanFields[] = [];
  if (exchange) {
    // The order printed beside the returned item does not identify the new purchase.
    for (let i = 0; i < lines.length; i++) {
      const code = lines[i]?.match(/^(?:art|firt)\s*\.?\s*\/\s*ean\s+(\d{4,14})$/i)?.[1];
      const name = lines[i + 1];
      if (!code || !name || !/\p{L}{3}/u.test(name) || /retour|motif|commande|total/i.test(name)) continue;
      const row = lines.slice(i + 2, i + 5).find(s => !/^\d+\s+piles?\b/i.test(s));
      // If OCR dropped the quantity, require a completed return above this
      // item and the end-of-items marker below it, plus matching amounts.
      const isolatedSale = lines.slice(Math.max(0, i - 3), i).some(s => /motif\s*:\s*retour/i.test(s))
        && lines.slice(i + 3, i + 6).some(s => /^nombre de lignes/i.test(s));
      if (!isolatedSale && !row?.startsWith("1")) continue;
      const amounts = row?.match(/^[1p]?\s*[x×]\s*(\d+[.,]\d{2})\s+(\d+[.,]\d{2})\s*[€A-Z*]*$/i);
      if (!amounts?.[1] || !amounts[2] || decimalAmount(amounts[1]) !== decimalAmount(amounts[2])) continue;
      items.push({ ...ticket, name, ...(toyStore ? { store: "Smyths Toys" } : {}), ...(purchase_date ? { purchase_date } : {}), price: decimalAmount(amounts[1]),
        product_reference: code, ...(toyStore ? { category: inferProductCategory(name) ?? "Jeux" } : {}) });
    }
    return items;
  }
  const subtotal = lines[end]?.match(/(\d+[.,]\d{2})\s*€?$/)?.[1];
  if (!subtotal || end <= start || (start >= 0 && end - start > 21)) return [];
  // When the food heading is lost, only recover consecutive recognizable
  // product rows immediately above a subtotal that balances to the cent.
  const rowPattern = /^(?:\d°?\s+)?(\p{L}.*?)\s+[;:|]?\s*(\d+[.,]\d{2})\s*€?$/u;
  let from = start + 1;
  if (start < 0) {
    from = end;
    while (from > 0 && end - from < 20 && inferProductCategory(lines[from - 1]?.match(rowPattern)?.[1])) from--;
  }
  const store = /carrefour\W+market/.test(normalized) ? "Carrefour Market" : receiptStore(lines);
  let cents = 0;
  for (const line of lines.slice(from, end)) {
    const row = line.match(rowPattern);
    if (!row?.[1] || !row[2] || /total|remise|reduction|retour|[-−]|\d\s*[x×]\s*\d/i.test(fold(row[1]))) return [];
    if (/[|¦]|\d+[.,]\d{2}/.test(row[1])) return [];
    const name = row[1].replace(/^po[eê]le\s+(\d{2})\s*c(?:m|[hnw](?:\s+[A-Za-z]{1,2})?)(?:\s+[”’"']+)?$/i, "Poêle $1 cm");
    const price = decimalAmount(row[2]);
    cents += Math.round(Number(price) * 100);
    const category = inferProductCategory(name);
    items.push({ ...ticket, name, price, ...(store ? { store } : {}), ...(purchase_date ? { purchase_date } : {}),
      ...(category ? { category } : {}) });
  }
  if (cents === Math.round(Number(decimalAmount(subtotal)) * 100)) return items;
  // Require independent corroboration before suggesting anything on a mismatch.
  if (!corroboration || start < 0 || items.length < 2) return [];
  const other = corroboration.split(/\r?\n/).map(s => s.trim().match(rowPattern));
  if (!lines.slice(from, end).every(line => {
    const row = line.match(rowPattern);
    return row?.[1] && row[2] && inferProductCategory(row[1]) &&
      other.some(r => r?.[1] && r[2] && fold(r[1]) === fold(row[1]!) && decimalAmount(r[2]) === decimalAmount(row[2]!));
  })) return [];
  // Recover explicit prices only from two separate, unambiguous OCR passes.
  // Never treat repeated rows in a single input as a second reading.
  const signature = (input: string) => {
    const rows = input.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const starts = rows.flatMap((s, i) => /\btotal\s+ali[mn]ent/i.test(s) ? [i] : []);
    const ends = rows.flatMap((s, i) => /\btotal\s+non[- ]*ali[mn]ent/i.test(s) ? [i] : []);
    const a = starts[0], b = ends[0];
    if (starts.length !== 1 || ends.length !== 1 || a === undefined || b === undefined
        || b - a !== items.length + 1) return;
    if (rows.some(s => /\b(remise|reduction|retour|remboursement|avoir|discount|coupon|promo)\b|(?:^|\s)[−-]\s*\d/.test(fold(s)))) return;
    const sum = rows[b]?.match(/(\d+[.,]\d{2})\s*€?$/)?.[1];
    if (!sum || !(Number(decimalAmount(sum)) > 0)) return;
    const names = new Set<string>(), prices = new Set<string>();
    const pairs: string[][] = [];
    for (const line of rows.slice(a + 1, b)) {
      const match = line.match(/^(?:\d°?\s+)?(\p{L}.*?)\s+(\d+[.,]\d{2})\s*€?$/u);
      if (!match?.[1] || !match[2]) return;
      const name = fold(match[1]).replace(/\s+/g, " ");
      const price = decimalAmount(match[2]);
      if (!/\d/.test(name) || /total|[|¦%]|\d+[.,]\d{2}|\d\s*[x×]\s*\d|\b(qte|quantite|lot de)\b/.test(name)
          || !isReceiptProductName(name) || names.has(name) || prices.has(price)
          || !(Number(price) > Number(decimalAmount(sum)) && Number(price) < 1_000_000)) return;
      names.add(name);
      prices.add(price);
      pairs.push([name, price]);
    }
    return JSON.stringify(pairs);
  };
  const primary = signature(text);
  if (primary && primary === signature(corroboration)) return items;
  return items.map(({ price: _ignored, ...item }) => item);
}

export function parseReceipt(text: string): ScanFields {
  const thermal = thermalItems(text);
  if (thermal) {
    const purchase_date = findDate(text);
    return thermal[0] ?? (purchase_date ? { purchase_date } : {});
  }
  const out: ScanFields = {};
  if (!text.trim()) return out;
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 1);
  const date = findDate(text);
  if (date) out.purchase_date = date;
  // Preserve the invoice date separately when explicitly printed.
  const invoiceLines = text.replace(/(facture(?:\/invoice)?\s*:[^\r\n]+)[ \t]*\r?\n[ \t]*(?:du\s*:\s*)?(?=\d)/gi, "$1 ")
    .split(/\r?\n/).filter(line => /\b(?:date de (?:la )?facture|date facture|facture\s*(?:du|le|\/invoice)|facture\s*:(?=\s*\w)|facture\s+[a-z0-9][a-z0-9 ./-]*\s+du)\b/i.test(fold(line)));
  // An invoice may print its issue date in a city/date/page heading.
  const issueHeadings = lines.filter(line => /^[\p{L} .'-]+,\s*le\s+\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s+page\s+\d+\s+(?:de|sur)\s+\d+\b/iu.test(line));
  const invoiceDate = findDate(invoiceLines.join("\n")) ?? (/\bfacture\b/i.test(text) ? findDate(issueHeadings.join("\n")) : undefined);
  const documentDate = invoiceDate ?? date;
  if (documentDate) out.order_date = documentDate;
  const identifiers = findDocumentIdentifiers(text);
  if (identifiers.invoice) out.invoice_number = identifiers.invoice;
  if (identifiers.order) out.purchase_order_number = identifiers.order;
  const order = identifiers.invoice ?? identifiers.order ?? findOrderNumber(text);
  if (order) out.order_number = order;
  const total = findTotal(text);
  if (total) out.price = total;
  const store = receiptStore(lines);
  if (store) out.store = store;

  // A printed EAN/ISBN table with an explicit unit TTC column is more reliable
  // than the invoice total (which may include shipping).
  if (/\bean\b/i.test(text) && /prix\s+unitaire\s+net\s+ttc/i.test(text) && /montant\s+net\s+ht/i.test(text)) {
    const bookRows = lines.map(line => line.match(/^\d+\s+(97[89]\d{10})\s+([A-Z0-9-]+)\s+1\s+(.+?)\s+(\d+[,.]\d{2})\s*(?:€|EUR)?\s+(\d+[,.]\d{2})\s*(?:€|EUR)?\s+(\d+[,.]\d{2})\s*(?:€|EUR)?$/i)).filter(row => row && row[1] && isbnCoverUrl(row[1]));
    if (bookRows.length === 1) {
      const row = bookRows[0];
      if (row && row[1] && row[3] && row[4] && row[5] && row[6] && isReceiptProductName(row[3])) {
        const ht = Number(row[4].replace(",", ".")), ttc = Number(row[5].replace(",", ".")), totalHt = Number(row[6].replace(",", "."));
        if (ht > 0 && ttc >= ht && ttc <= ht * 1.31 && Math.abs(ht - totalHt) < 0.011) {
          const title = row[3].split(/\s+\/\s+/)[0] ?? row[3];
          const brand = BRANDS.find(b => fold(row[3] ?? "").includes(fold(b)));
          out.name = shortenProductTitle(title);
          out.product_reference = row[1];
          out.price = ttc.toFixed(2);
          if (brand) out.brand = brand;
          return out;
        }
      }
    }
  }

  // Single-item receipt with a separately printed code, quantity and unit TTC above its label.
  if (/reference de l'achat\s+code\s+qte\s+p\.?u\.?ttc/i.test(fold(text))) {
    const productRows = lines.map((line,index) => ({match:line.match(/^encaiss[eé] au nom et pour le compte de\s+(\d{5,18})\s+1\s+(\d+[,.]\d{2})\s+(\d+[,.]\d{2})\s+(\d+[,.]\d{2})$/i),name:lines[index+1]})).filter(row => row.match && row.name && isReceiptProductName(row.name));
    if (productRows.length === 1) {
      const row = productRows[0];
      if (row?.match?.[1] && row.match[2] && row.match[4] && row.name && Number(row.match[2].replace(",",".")) === Number(row.match[4].replace(",","."))) {
        const category = inferProductCategory(row.name);
        if (category) {
          out.name = shortenProductTitle(row.name);
          out.category = category;
          out.product_reference = row.match[1];
          out.price = Number(row.match[2].replace(",",".")).toFixed(2);
          const brand = BRANDS.find(b => (" " + fold(row.name ?? "") + " ").includes(" " + fold(b) + " "));
          if (brand) out.brand = brand;
          return out;
        }
      }
    }
  }

  const candidates = lines.map((line, index) => {
    const name = cleanLine(line);
    const n = fold(name);
    if (/^[-_]{3,}|[-_]{3,}$/.test(name) || !isReceiptProductName(name) || STORES.some(s => n === fold(s))) return null;
    const inferred = inferProductCategory(name);
    const hit = inferred ?? CATEGORY_HINTS.find(([, keys]) => keys.some(k => n.includes(k)))?.[0];
    const brand = BRANDS.find(b => new RegExp("(?:^|[^a-z0-9])" + fold(b).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:$|[^a-z0-9])").test(n));
    if (!hit && !brand) return null;
    if (brand && n === fold(brand)) return null;
    const nearby = lines.slice(Math.max(0, index - 1), index + 2).join(" ");
    const score = (hit ? 5 : 0) + (brand ? 4 : 0) + (/\d+[,.]\d{2}/.test(nearby) ? 2 : 0);
    return { name, hit, brand, score };
  }).filter((c): c is NonNullable<typeof c> => c !== null).sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best && (!candidates[1] || candidates[1].score < best.score || fold(candidates[1].name) === fold(best.name))) {
    out.name = shortenProductTitle(best.name);
    if (best.hit) out.category = best.hit;
    if (best.brand) out.brand = best.brand;
  }
  if (out.name) {
    Object.assign(out, explicitReceiptDetails(lines));
    // A printed ISBN in a product table can identify a book even without a label on its row.
    const bookCodes = [...new Set(lines.flatMap(line => [...line.matchAll(/\b97[89]\d{10}\b/g)].map(m => m[0])).filter(code => isbnCoverUrl(code)))];
    if (/\b(?:ean|isbn)\b/i.test(text) && bookCodes.length === 1 && bookCodes[0] && !out.product_reference) out.product_reference = bookCodes[0];
    const barcodes = [...new Set(lines.flatMap(line => [...line.matchAll(/(?:EAN(?:-13)?|GTIN|UPC|code[- ]barres)\s*[:=]?\s*(\d{8,14})\b/gi)].map(m => validProductBarcode(m[1] ?? "")).filter((v): v is string => !!v)))];
    const rowCode = best && productRowCode(best.name);
    if (rowCode && !barcodes.includes(rowCode)) barcodes.push(rowCode);
    if (!out.product_reference && barcodes.length === 1 && barcodes[0]) out.product_reference = barcodes[0];
    if (!out.product_reference && !barcodes.length) {
      const asins = [...new Set([...text.matchAll(/\bASIN\s*[:=#]?\s*(B[0O][A-Z0-9]{8})\b/gi)].map(m => m[1]?.toUpperCase()))];
      if (asins.length === 1 && asins[0]) out.product_reference = asins[0];
    }
  }
  if (best && candidates.some(c => c !== best && c.hit && best.hit && fold(c.name) !== fold(best.name) && !fold(c.name).includes(fold(best.name)) && !fold(best.name).includes(fold(c.name)))) {
    delete out.price;
  }
  return out;
}

/** Conservative local detection of distinct purchased rows, with their own printed prices.
 * Explicit structured tables support integer quantities; ambiguous or unpriced rows are declined.
 * Never spread a global warranty/serial/reference or the invoice total across items.
 */
export function parseReceiptItems(text: string, corroboration?: string): ScanFields[] {
  const thermal = thermalItems(text, corroboration);
  if (thermal) return thermal.length > 1 ? thermal : [];
  const shared = parseReceipt(text);
  // Structured HT tables: only use a single explicit VAT rate and reconciled row amounts.
  const tableLines = text.split(/\r?\n/);
  const header = tableLines.findIndex(line => /quantit[eé]/i.test(line) && /montant\s+HT/i.test(line) && /PU\s+HT/i.test(line));
  const rates = [...new Set([...text.matchAll(/\b(?:TVA|taux(?: de)? TVA)\s*[: ]\s*(\d{1,2}(?:[,.]\d+)?)\s*%/gi)].map(m => Number((m[1] ?? "").replace(",", "."))))];
  // Some invoices print a VAT table with the percentage in the next numeric row.
  const vatHeader = tableLines.findIndex(line => /^\s*TVA\s*\(%\)\s+Montant HT\s+Montant TVA\s*$/i.test(line));
  if (vatHeader >= 0) {
    const row = tableLines.slice(vatHeader + 1).find(line => line.trim())?.trim().match(/^(\d{1,2}[,.]\d{2})\s+(\d+[,.]\d{2})\s+(\d+[,.]\d{2})$/);
    if (row?.[1] && row[2] && row[3]) {
      const decimal = (v: string) => Number(v.replace(",", "."));
      const r = decimal(row[1]), base = decimal(row[2]), tax = decimal(row[3]);
      if (base > 0 && Math.abs(Math.round(base * r) / 100 - tax) < 0.011 && !rates.includes(r)) rates.push(r);
    }
  }
  const rate = rates[0];
  if (header >= 0 && rates.length === 1 && rate !== undefined && rate >= 0 && rate <= 30) {
    const structured: ScanFields[] = [];
    let acceptedRows = 0;
    const rows = tableLines.slice(header + 1);
    for (let index = 0; index < rows.length; index++) {
      const raw = rows[index] ?? "";
      const match = raw.trim().match(/^([A-Z0-9][A-Z0-9-]{4,30})\s+(.+?)\s+(\d+(?:[,.]00)?)\s+(?:pc\.?|pcs|unit[eé]s?)\s+(\d+[,.]\d{2})\s+(\d+[,.]\d{2})\s+(\d+[,.]\d{2})$/i);
      if (!match) continue;
      const [, reference, printedName, qty, , net, total] = match;
      if (!reference || !printedName || !qty || !net || !total) continue;
      const number = (v: string) => Number(v.replace(",", "."));
      const quantity = number(qty);
      if (!isReference(reference) || !isReceiptProductName(printedName) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || Math.abs(number(net) * quantity - number(total)) > 0.011) continue;
      // Preserve a model continuation that begins with a numeric model designation.
      const following = (rows[index + 1] ?? "").trim();
      const name = /^\d{2,5}\s+[A-Z][A-Z0-9-]+(?:\s+[A-Z0-9-]+){0,8}$/i.test(following) ? printedName + " " + following : printedName;
      const category = inferProductCategory(name) ?? "Autre";
      const row = parseReceipt(name);
      const cents = Math.round(number(total) * (1 + rate / 100) * 100);
      if (cents <= 0 || cents >= 100_000_000) continue;
      acceptedRows++;
      // Keep each physical item separate; distribute rounding cents without duplicating the line total.
      for (let unit = 0; unit < quantity; unit++) {
        const unitCents = Math.floor(cents / quantity) + (unit < cents % quantity ? 1 : 0);
        structured.push({ name: shortenProductTitle(name), category, product_reference: reference,
          price: (unitCents / 100).toFixed(2),
          ...(row.brand ? { brand: row.brand } : {}),
          ...(shared.store ? { store: shared.store } : {}),
          ...(shared.purchase_date ? { purchase_date: shared.purchase_date } : {}),
          ...(shared.order_number ? { order_number: shared.order_number } : {}),
          ...(shared.invoice_number ? { invoice_number: shared.invoice_number } : {}),
          ...(shared.purchase_order_number ? { purchase_order_number: shared.purchase_order_number } : {}),
          ...(shared.order_date ? { order_date: shared.order_date } : {}) });
      }
    }
    const expected = rows.filter(line => /^[A-Z0-9][A-Z0-9-]{4,30}\s+.+\s+\d+(?:[,.]00)?\s+(?:pc\.?|pcs|unit[eé]s?)\s+/i.test(line.trim())).length;
    if (acceptedRows === expected && structured.length >= 2 && structured.length <= 20) return structured;
    // Do not fall back to a partial list from a recognized but ambiguous table.
    if (expected > 0) return [];
  }
  const items = new Map<string, ScanFields>();
  const ambiguous = new Set<string>();
  for (const raw of text.split(/\r?\n/).map(line => line.trim())) {
    if (!isReceiptProductName(raw)) continue;
    // Do not mistake product codes, multiple monetary columns, or group totals for a unit price.
    const product = pricedProduct(raw);
    if (!product) continue;
    let name = product.name;
    const quantity = name.match(/^(\d+)\s*[x×]\s*/i);
    if (quantity && Number(quantity[1]) !== 1) continue;
    if (quantity) name = name.slice(quantity[0].length).trim();
    if (/\b\d+\s*[x×]\s*\d|\b(?:qte|quantite|lot de)\b/i.test(fold(name))) continue;
    if (!isReceiptProductName(name)) continue;
    const category = inferProductCategory(name);
    if (!category) continue;
    const row = parseReceipt(name);
    const price = Number(product.price);
    if (!Number.isFinite(price) || price <= 0 || price >= 1_000_000) continue;
    const key = fold(name).replace(/\s+/g, " ");
    if (items.has(key)) { ambiguous.add(key); continue; }
    const code = productRowCode(name);
    items.set(key, {
      ...(code ? { product_reference: code } : {}),
      name: shortenProductTitle(name), category, price: price.toFixed(2),
      ...(row.brand ? { brand: row.brand } : {}),
      ...(shared.store ? { store: shared.store } : {}),
      ...(shared.purchase_date ? { purchase_date: shared.purchase_date } : {}),
      ...(shared.order_number ? { order_number: shared.order_number } : {}),
      ...(shared.invoice_number ? { invoice_number: shared.invoice_number } : {}),
      ...(shared.purchase_order_number ? { purchase_order_number: shared.purchase_order_number } : {}),
      ...(shared.order_date ? { order_date: shared.order_date } : {}),
    });
  }
  for (const key of ambiguous) items.delete(key);
  return items.size >= 2 && items.size <= 20 ? [...items.values()] : [];
}

/** Compare complete passes so values from different rows never get combined. */
export function receiptReadScore(text: string, confidence: number) {
  const fields = parseReceipt(text);
  return (fields.name ? 4 : 0) + (fields.price ? 3 : 0) + (fields.purchase_date ? 2 : 0)
    + (fields.store ? 1 : 0) + (fields.product_reference ? 1 : 0)
    + (parseReceiptItems(text).length > 1 ? 6 : 0)
    + Math.min(100, Math.max(0, confidence || 0)) / 100;
}

/** Locally flatten uneven lighting on thermal paper. The original attachment is never changed. */
async function contrastReceipt(file: Blob, alternate = false, inverted = false) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    image.src = url;
    await image.decode();
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    // Look for a bright continuous paper strip between two dark margins.
    canvas.width = canvas.height = 128;
    ctx.drawImage(image, 0, 0, 128, 128);
    const small = ctx.getImageData(0, 0, 128, 128).data;
    const landscape = image.width > image.height;
    const profile = Array.from({ length: 128 }, (_, x) => {
      let sum = 0;
      for (let y = 0; y < 128; y++) sum += small[4 * (landscape ? x * 128 + y : y * 128 + x) + 1]!;
      return sum / 128;
    });
    const high = Math.max(...profile), low = Math.min(...profile);
    const bright = (v: number) => v > low + (high - low) * 0.62;
    const left = profile.findIndex(bright), right = 128 - [...profile].reverse().findIndex(bright);
    const strip = high - low > 55 && left > 3 && right < 125 && right - left > 24
      && profile.slice(left, right).every(bright);
    const rotate = strip && landscape;
    const span = rotate ? image.height : image.width;
    const offset = strip ? span * (left + 1) / 128 : 0;
    const w = strip ? span * (right - left - 2) / 128 : span;
    const h = rotate ? image.width : image.height;
    // Keep characters readable without letting full-resolution camera images exhaust mobile memory.
    const longest = Math.max(w, h);
    const target = strip && longest > 3000 ? (alternate ? 1850 : 2750)
      : alternate ? (longest < 1100 ? 1850 : 2750) : 3000;
    const scale = Math.min(alternate ? 3 : 2, target / longest, Math.sqrt(3200000 / (w * h)));
    const width = canvas.width = Math.max(1, Math.round(w * scale));
    const height = canvas.height = Math.max(1, Math.round(h * scale));
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    if (inverted) {
      ctx.translate(width, height);
      ctx.scale(-1, -1);
    }
    if (rotate) {
      ctx.translate(0, height);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(image, 0, offset, h, w, 0, 0, height, width);
    } else ctx.drawImage(image, offset, 0, w, h, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const gray = new Uint8Array(width * height);
    const sums = new Int32Array(width);
    for (let i = 0; i < gray.length; i++) {
      const j = i * 4;
      gray[i] = (pixels.data[j]! + 2 * pixels.data[j + 1]! + pixels.data[j + 2]!) >> 2;
    }
    const radius = Math.max(12, Math.round(width / 36));
    // Sliding window uses only one row of sums on mobile.
    for (let y = 0; y < height; y++) {
      const top = Math.max(0, y - radius), bottom = Math.min(height - 1, y + radius);
      const start = y === 0 ? 0 : y + radius;
      for (let row = start; row <= bottom; row++) {
        for (let x = 0; x < width; x++) sums[x] = sums[x]! + gray[row * width + x]!;
      }
      if (y > radius) {
        for (let x = 0; x < width; x++) sums[x] = sums[x]! - gray[(top - 1) * width + x]!;
      }
      let total = 0;
      for (let x = 0; x < Math.min(width, radius); x++) total += sums[x]!;
      for (let x = 0; x < width; x++) {
        if (x + radius < width) total += sums[x + radius]!;
        if (x > radius) total -= sums[x - radius - 1]!;
        const count = (bottom - top + 1) * (Math.min(width, x + radius + 1) - Math.max(0, x - radius));
        const i = y * width + x;
        const value = 255 - 7 * (total / count - gray[i]! - 5);
        pixels.data[4*i] = pixels.data[4*i+1] = pixels.data[4*i+2] = value;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    return blob ? { blob, strip } : null;
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

export async function readReceiptText(file: File | Blob, onProgress?: (percent: number) => void, onAlternate?: (text: string) => void): Promise<string> {
  const { createWorker, PSM } = await import("tesseract.js");
  let retry = false;
  const worker = await createWorker("fra", 1, {
    logger: (m) => {
      if (m.status === "recognizing text") onProgress?.(Math.round((retry ? 50 : 0) + m.progress * 50));
    },
  });
  try {
    const enhanced = await contrastReceipt(file).catch(() => null);
    const preparedFirst = enhanced?.strip ?? false;
    async function recognize(prepared: boolean, source = enhanced) {
      if (prepared) await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      const { data } = await worker.recognize(prepared && source ? source.blob : file, { rotateAuto: prepared });
      return { text: data.text.trim(), confidence: data.confidence };
    }
    const first = await recognize(preparedFirst).catch(() => null);
    const text = first?.text ?? "";
    const fields = parseReceipt(text);
    if (!enhanced || (fields.name && fields.price && fields.purchase_date && (first?.confidence ?? 0) >= 65)
        || parseReceiptItems(text).length > 1) return text;
    retry = true;
    // A long paper strip gives us an axis, but the heading can be at either end.
    // Retry in the opposite direction only when no upright anchors survived.
    const flip = preparedFirst && !fields.purchase_date && !(fields.name && fields.price) &&
      !/\b(?:total|tva|carte|montant|facture|prix|ticket|vente|retour|magasin|article|description|merci|bancaire)\b/i.test(text);
    const alternate = preparedFirst ? await contrastReceipt(file, true, flip).catch(() => null) : enhanced;
    const second = await recognize(!!alternate, alternate).catch(() => null);
    if (!second) return text;
    const preferSecond = receiptReadScore(second.text, second.confidence) > receiptReadScore(text, first?.confidence ?? 0);
    onAlternate?.(preferSecond ? text : second.text);
    return preferSecond ? second.text : text;
  } finally {
    onProgress?.(100);
    await worker.terminate();
  }
}
