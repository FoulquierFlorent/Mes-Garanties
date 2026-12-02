import { describe, expect, it } from "vitest";
import { addMonths, entryStatus } from "./maintenance";
import { canAddItem } from "./plans";
import { findOrderNumber, shortenProductTitle } from "./scan";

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
