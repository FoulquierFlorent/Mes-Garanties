import { expect, it } from "vitest";
import { parseReceipt, parseReceiptItems } from "@/lib/scan";

const exchange = `Smyths Toys
Retour de marchandise
Art./EAN 555555
Puzzle
-1 x 10,00 -10,00
Motif: retour
No de commande: FR123456
Art ./EAN 222222
Circuit de course
2 piles AA nécessaires
1x 44,95 44,95 G
Carte Bancaire EUR 34,95
04/01/25`;

it("keeps the positive line and never borrows the return order or net payment", () => {
  expect(parseReceipt(exchange)).toEqual({ name: "Circuit de course", price: "44.95",
    purchase_date: "2025-01-04", category: "Jeux", product_reference: "222222", store: "Smyths Toys" });
  expect(parseReceiptItems(exchange)).toEqual([]);
  expect(parseReceipt(exchange.replace("1x 44,95", "-1x 44,95")).price).toBeUndefined();
});

const basket = `Carrefour <
market
Pain 2.00€
TOTAL ALIMENTAIRE 2.00€
7 POELE 20 CH 12.50€
7 BOUILLOIRE 25.00€
TOTAL NON ALIMENTAIRE 37.50€
TOTAL A PAYER 39.50€
05/08/2025`;

it("reconciles non-food items only and ignores the amount paid", () => {
  expect(parseReceiptItems(basket)).toEqual(["Poêle 20 cm", "BOUILLOIRE"].map((name,i) => ({
    name, price: i ? "25.00" : "12.50", category: "Cuisine", store: "Carrefour Market", purchase_date: "2025-08-05",
  })));
  const partial = basket.replace("25.00", "26.00");
  expect(parseReceiptItems(partial)).toEqual([]);
  expect(parseReceipt(partial).price).toBeUndefined();
});

it("does not promote noisy OCR and a payment total into an item", () => {
  for (const text of [
    "Market\nee 7 POELE R ee | 24.998 EE em\nTOTAL A PAYER 67.21€",
    "TVA DESCRIPTION QTE x PU MONTANT TTC\nBOUILLOIRE\n4 ARTICLES TOTAL 77.00",
    "TOTAL ALIMENTAIRE 15.50\nPOELE\nTOTAL 70.50",
  ]) {
    expect(parseReceipt(text).price).toBeUndefined();
    expect(parseReceipt(text).name).toBeUndefined();
    expect(parseReceiptItems(text)).toEqual([]);
  }
});

it("recovers a missing heading only when product prices reconcile", () => {
  const damaged = basket.replace("TOTAL ALIMENTAIRE 2.00€", "T0T ALI").replace("20 CH", "20 CN").replace("CH ", "CH | ");
  expect(parseReceiptItems(damaged).map(item => item.name)).toEqual(["Poêle 20 cm", "BOUILLOIRE"]);
  expect(parseReceiptItems(damaged.replace("37.50", "37.51"))).toEqual([]);
});

it("requires both sale boundaries when scanning a missing quantity after a return", () => {
  const faded = exchange.replace("Smyths", "Snyths").replace("1x 44,95", "x 44,95");
  expect(parseReceipt(faded).price).toBeUndefined();
  const bounded = faded.replace("Carte Bancaire", "Nombre de lignes 2\nCarte Bancaire");
  expect(parseReceipt(bounded)).toMatchObject({ name: "Circuit de course", price: "44.95", store: "Smyths Toys" });
  expect(parseReceipt(bounded.replace("x 44,95", "-1 x 44,95")).price).toBeUndefined();
  expect(parseReceipt(bounded.replace("x 44,95", "x 44,85")).price).toBeUndefined();
});

it("rejects table separators as products and cleans OCR punctuation after dimensions", () => {
  expect(parseReceipt("----Table des taxes----\nTVA 2.00").name).toBeUndefined();
  expect(parseReceiptItems(basket.replace("20 CH", "20 CH rs"))[0]?.name).toBe("Poêle 20 cm");
  expect(parseReceiptItems(basket.replace("20 CH", "20 CW ”"))[0]?.name).toBe("Poêle 20 cm");
});
