import { itemWarranties, warrantyStatus, type Status } from "@/lib/warranty";
import type { Item } from "@/lib/items";

export type InsuranceRow = {
  id: string;
  name: string;
  category: string;
  brand: string | null;
  owner: string;
  purchaseDate: string;
  orderNumber: string | null;
  price: number | null;
  warranties: { label: string; end: string; status: Status | "upcoming" }[];
  overall: Status | "upcoming" | null;
};

/** Récapitulatif du dossier : un objet par ligne, valeur totale déclarée. */
export function buildInsuranceRows(
  items: Item[],
  today: string,
  names: Record<string, string> = {},
) {
  const rows: InsuranceRow[] = items.map((it) => {
    const warranties = itemWarranties(it).map((w) => ({
      ...w,
      status: warrantyStatus(it, w, today),
    }));
    const overall: Status | "upcoming" | null =
      warranties.length === 0
        ? null
        : warranties.some((w) => w.status === "active")
          ? "active"
          : warranties.some((w) => w.status === "soon")
            ? "soon"
            : warranties.some((w) => w.status === "upcoming")
              ? "upcoming"
              : "expired";
    return {
      id: it.id,
      name: it.name,
      category: it.category,
      brand: it.brand,
      owner: names[it.user_id] ?? "—",
      purchaseDate: it.purchase_date,
      orderNumber: it.order_number,
      price: it.price,
      warranties,
      overall,
    };
  });
  const total = Math.round(rows.reduce((s, r) => s + (r.price ?? 0), 0) * 100) / 100;
  return { rows, total, unpriced: rows.filter((r) => r.price == null).length };
}

export const STATUS_TEXT: Record<Status | "upcoming", string> = {
  active: "Couverte",
  soon: "Bientôt expirée",
  expired: "Expirée",
  upcoming: "À venir",
};

/** Garde les objets dont la date d'achat est dans la période (bornes incluses, null = pas de borne). */
export function filterItemsByPeriod(items: Item[], from: string | null, to: string | null): Item[] {
  return items.filter((i) => (!from || i.purchase_date >= from) && (!to || i.purchase_date <= to));
}

/** Nom de fichier du dossier : offre, période et date du jour, sans accents ni espaces. */
export function insuranceFileName(plan: string, periodLabel: string, today: string): string {
  const slug = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `dossier-assurance-${slug(plan)}-${slug(periodLabel)}-${today}.pdf`;
}

/** Les polices PDF standard ne connaissent pas certains espaces/caractères. */
const clean = (s: string) =>
  s
    .replace(/[\u202F\u00A0]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\u00A0-\u00FF€'"–—…°]/g, "");
const euro = (n: number) =>
  clean(new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n));
const date = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("fr-FR");

export type ReceiptFile = { itemId: string; name: string; blob: Blob };

export async function makeInsurancePdf(opts: {
  owner: string;
  items: Item[];
  names: Record<string, string>;
  today: string;
  receipts: ReceiptFile[];
  periodLabel?: string;
  inventoryOnly?: boolean;
}): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const title = opts.inventoryOnly
    ? "Inventaire — Mes garanties"
    : "Dossier d'assurance — Mes garanties";
  const receipts = opts.inventoryOnly ? [] : opts.receipts;
  doc.setTitle(title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { rows, total, unpriced } = buildInsuranceRows(opts.items, opts.today, opts.names);
  const W = 595,
    H = 842,
    M = 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const ink = rgb(0.12, 0.12, 0.14),
    muted = rgb(0.45, 0.45, 0.48);
  const text = (s: string, x: number, size = 10, f = font, color = ink) =>
    page.drawText(clean(s), { x, y, size, font: f, color });
  const fit = (s: string, max: number, size: number, f = font) => {
    let t = clean(s);
    while (t.length > 1 && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -2) + "…";
    return t;
  };
  const ensure = (h: number) => {
    if (y - h < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };

  text(title, M, 20, bold);
  y -= 22;
  text(
    `Établi pour ${opts.owner} le ${date(opts.today)} — ${opts.periodLabel ?? "Toutes les dates"}`,
    M,
    10,
    font,
    muted,
  );
  y -= 26;
  text(
    `${rows.length} objet(s) enregistré(s) · Valeur d'achat totale : ${euro(total)}`,
    M,
    12,
    bold,
  );
  y -= 16;
  if (unpriced) {
    text(`${unpriced} objet(s) sans prix renseigné.`, M, 9, font, muted);
    y -= 14;
  }
  y -= 10;

  const cols: number[] = [M, M + 150, M + 212, M + 270, M + 330];
  const header = () => {
    [
      "Objet",
      "Date d'achat",
      "Valeur",
      opts.inventoryOnly ? "" : "Justificatifs",
      "Garanties",
    ].forEach((h, i) => text(h, cols[i]!, 9, bold, muted));
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: muted });
    y -= 14;
  };
  header();
  for (const r of rows) {
    const files = receipts.filter((f) => f.itemId === r.id);
    const lines = Math.max(r.orderNumber ? 3 : 2, r.warranties.length * 2);
    ensure(lines * 11 + 10);
    if (y === H - M) header();
    const top = y;
    text(fit(r.name, 145, 10, bold), cols[0]!, 10, bold);
    y -= 11;
    text(
      fit([r.category, r.brand, r.owner].filter(Boolean).join(" · "), 145, 8),
      cols[0]!,
      8,
      font,
      muted,
    );
    if (r.orderNumber) {
      y -= 10;
      text(fit(`N° ${r.orderNumber}`, 145, 8), cols[0]!, 8, font, muted);
    }
    const bottom = y;
    y = top;
    text(date(r.purchaseDate), cols[1]!);
    const value = r.price == null ? "—" : euro(r.price);
    text(value, cols[2]!, Math.min(10, 540 / font.widthOfTextAtSize(value, 10)));
    if (!opts.inventoryOnly)
      text(files.length ? `${files.length} en annexe` : "Aucun", cols[3]!, 8);
    r.warranties.forEach((w) => {
      text(fit(w.label, W - M - cols[4]!, 8), cols[4]!, 8, bold);
      y -= 11;
      text(
        `${STATUS_TEXT[w.status]} — ${date(w.end)}`,
        cols[4]!,
        8,
        font,
        w.status === "expired" ? muted : ink,
      );
      y -= 11;
    });
    if (r.warranties.length === 0) {
      text(fit("Aucune garantie à date déterminée", W - M - cols[4]!, 8), cols[4]!, 8, font, muted);
      y -= 11;
    }
    y = Math.min(y, bottom - 11) - 8;
    page.drawLine({
      start: { x: M, y: y + 12 },
      end: { x: W - M, y: y + 12 },
      thickness: 0.2,
      color: rgb(0.85, 0.85, 0.85),
    });
  }

  // Biens sans justificatif : valeur déclarée et informations disponibles.
  const noProof = rows.filter((r) => !receipts.some((f) => f.itemId === r.id));
  if (!opts.inventoryOnly && noProof.length) {
    ensure(90);
    y -= 14;
    text("Biens sans justificatif", M, 14, bold);
    y -= 16;
    text(
      "Ces biens n'ont ni facture ni ticket en annexe. Les informations ci-dessous sont déclaratives.",
      M,
      9,
      font,
      muted,
    );
    y -= 18;
    for (const r of noProof) {
      ensure(30);
      text(fit(r.name, 260, 10, bold), M, 10, bold);
      text(
        r.price == null ? "Valeur non renseignée" : `Valeur déclarée : ${euro(r.price)}`,
        M + 270,
        10,
      );
      y -= 11;
      const info = [
        `Acheté le ${date(r.purchaseDate)}`,
        r.brand,
        r.orderNumber ? `N° ${r.orderNumber}` : null,
        `Membre : ${r.owner}`,
      ]
        .filter(Boolean)
        .join(" · ");
      text(fit(info, W - 2 * M, 8), M, 8, font, muted);
      y -= 14;
    }
    const declared = Math.round(noProof.reduce((s, r) => s + (r.price ?? 0), 0) * 100) / 100;
    if (declared > 0) {
      text(`Valeur déclarée totale sans justificatif : ${euro(declared)}`, M, 10, bold);
      y -= 14;
    }
  }

  // Annexes : chaque justificatif à la suite, rattaché à son objet.
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  for (const f of receipts) {
    const label = `Justificatif — ${byId.get(f.itemId) ?? ""} — ${f.name.replace(/^\d+-/, "")}`;
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    try {
      if (f.blob.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        const src = await PDFDocument.load(bytes);
        if (!src.getPageCount()) throw new Error("annexe_illisible");
        const copied = await doc.copyPages(src, src.getPageIndices());
        copied.forEach((p, i) => {
          doc.addPage(p);
          if (i === 0)
            p.drawText(fit(label, p.getWidth() - 40, 8), {
              x: 20,
              y: 12,
              size: 8,
              font,
              color: muted,
            });
        });
        continue;
      }
      const img =
        /png/i.test(f.blob.type) || /\.png$/i.test(f.name)
          ? await doc.embedPng(bytes)
          : await doc.embedJpg(bytes);
      page = doc.addPage([W, H]);
      y = H - M;
      text(fit(label, W - 2 * M, 11, bold), M, 11, bold);
      const s = Math.min((W - 2 * M) / img.width, (H - 2 * M - 30) / img.height, 1);
      page.drawImage(img, {
        x: M,
        y: H - M - 20 - img.height * s,
        width: img.width * s,
        height: img.height * s,
      });
    } catch {
      throw new Error("annexe_illisible");
    }
  }
  const out = await doc.save();
  return new Blob([out as BlobPart], { type: "application/pdf" });
}
