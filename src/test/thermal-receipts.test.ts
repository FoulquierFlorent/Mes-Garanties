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
