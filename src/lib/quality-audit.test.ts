import { describe, expect, it } from "vitest";
import { mergeReceiptFields } from "./receipt-ai";
import { addMonths, entryStatus } from "./maintenance";
import { canAddItem } from "./plans";
import { findDocumentIdentifiers, findOrderNumber, parseReceiptItems, shortenProductTitle } from "./scan";

describe("Quality audit regressions", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2026-08-31", 6, "2027-02-28"],
    ["2026-12-15", 1, "2027-01-15"],
  ] as const)("clamps maintenance date %s + %s months", (date, months, expected) => {
    expect(addMonths(date, months)).toBe(expected);
  });
  it("uses calendar days across daylight saving changes", () => {
    expect(entryStatus({ kind: "courant", done_date: null, next_date: "2026-04-15", amount: null, covered_amount: null }, "2026-03-16")).toBe("bientot");
  });
  it.each(["gratuit", "unknown", null, undefined])("limits non-premium plan %s", (plan) => {
    expect(canAddItem(plan, 4)).toBe(true);
    expect(canAddItem(plan, 5)).toBe(false);
  });
  it.each(["solo", "famille", "titane"])("allows premium plan %s", (plan) => {
    expect(canAddItem(plan, 100)).toBe(true);
  });
  it.each([
    ["Dyson V15 Detect Absolute - livraison gratuite", "Dyson V15 Detect Absolute"],
    ["Samsung Galaxy S25 garantie constructeur 2 ans", "Samsung Galaxy S25"],
    ["PlayStation 5 Slim - offre promotionnelle", "PlayStation 5 Slim"],
    ["iPhone 16 Pro", "iPhone 16 Pro"],
  ])("normalizes title %s", (input, expected) => {
    expect(shortenProductTitle(input)).toBe(expected);
  });
});

describe("Receipt document identifiers — synthetic regression fixtures", () => {
  it.each([
    ["N° facture : 00812345", "00812345"],
    ["FACTURE/INVOICE : 735000123", "735000123"],
    ["Votre commande #201000123", "201000123"],
    ["FACTURE F905 QE12345-26/003 du 01.12.2026", "F905 QE12345-26/003"],
    ["COMMANDE : ABC123456\nFACTURE/INVOICE : 735000123", "735000123"],
    ["Numéro de la facture\nFR123ABC456", "FR123ABC456"],
  ])("recognizes %s", (input, expected) => {
    expect(findOrderNumber(input)).toBe(expected);
  });
});

describe("Structured receipt rows and distinct document identifiers", () => {
  it("preserves invoice and order identifiers independently", () => {
    expect(findDocumentIdentifiers("FACTURE F905 QE12345-26/003 du 01.12.2026\nVotre commande #201000123")).toEqual({invoice:"F905 QE12345-26/003",order:"201000123"});
  });
  it("reads a split invoice label", () => {
    expect(findDocumentIdentifiers("Numéro de la facture\nFR123ABC456").invoice).toBe("FR123ABC456");
  });
  it("allocates tax-inclusive line totals across physical units without duplicating money", () => {
    const rows = parseReceiptItems("MODYF\nRéf. Article Désignation Quantité Unité PU HT brut PU HT net Montant HT\nA12345 PANTALON CLASSIC GRIS S 1,00 pc. 20,83 20,83 20,83\nB12345 CHAUSS. BASSES CARBON 1,00 pc. 67,31 67,31 67,31\n290 S1PL SR ESD MARINE 42\nC12345 TEE-SHIRT JOB NOIR M 2,00 pc. 5,31 5,31 10,62\nTVA 20 %");
    expect(rows).toHaveLength(4);
    expect(rows.map(r => r.price)).toEqual(["25.00","80.77","6.37","6.37"]);
    expect(rows[1]?.name).toContain("290 S1PL");
    expect(rows[2]?.product_reference).toBe("C12345");
  });
});

describe("Receipt extraction metadata merge", () => {
  it("preserves independent explicit document IDs and dates", () => {
    expect(mergeReceiptFields({ name:"Aspirateur", invoice_number:"00812345", purchase_order_number:"ABC123", purchase_date:"2026-11-30", order_date:"2026-12-01" }, {name:"Aspirateur Dyson", order_number:"ABC123", purchase_date:"2026-12-01", brand:"Dyson"})).toMatchObject({invoice_number:"00812345",purchase_order_number:"ABC123",order_number:"00812345",purchase_date:"2026-11-30",order_date:"2026-12-01",brand:"Dyson"});
  });
  it("does not copy a different product reference", () => {
    expect(mergeReceiptFields({name:"Aspirateur",product_reference:"ABC123"},{name:"Téléviseur"}).product_reference).toBeUndefined();
  });
  it("can complete document metadata without a remote product name", () => {
    expect(mergeReceiptFields({name:"Aspirateur",brand:"Dyson"},{invoice_number:"00812345"})).toMatchObject({name:"Aspirateur",brand:"Dyson",invoice_number:"00812345",order_number:"00812345"});
  });
});
