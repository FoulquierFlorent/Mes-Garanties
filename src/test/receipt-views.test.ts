import { expect, it } from "vitest";
import { parseReceipt, parseReceiptItems } from "@/lib/scan";
import { joinReceiptViews } from "@/lib/receipt-views";

it("shares the merchant and date across overlapping close-ups without doubling an article", () => {
  const text = joinReceiptViews(["Carrefour Market\nTotal alimentaire 6,00", "TOTAL ALIMENTAIRE 6,00\n7 POELE 20 CM 11,00\n7 POELE 30 CM 15,00", "7 POELE 30 CM 15,00\nTOTAL NON ALIMENTAIRE 26,00\n12/01/2026"]);
  const items = parseReceiptItems(text);
  expect(items.map(x => x.price)).toEqual(["11.00", "15.00"]);
  for (const item of items) expect(item).toMatchObject({store:"Carrefour Market",purchase_date:"2026-01-12"});
});

it("reads the shop, item and ticket number from three views", () => {
  expect(parseReceipt(joinReceiptViews(["DARTY", "Bouilloire 15,00 €", "TOTAL 15,00 €\nTicket N° 505050\n13/04/2025"]))).toMatchObject({
    store: "Darty", name:"Bouilloire", price:"15.00", order_number:"505050", purchase_date:"2025-04-13",
  });
});

it("keeps a labelled ticket ID but withholds inconsistent prices even on corroborated lines", () => {
  const page = "Total alimentaire 6,00\n7° POELE 20 CH 11,00\n7 POELE 30 CH 15,00\nTOTAL NON ALIMENTAIRE 16,00\nN° fiscal du ticket : 505050";
  expect(parseReceiptItems(page)).toEqual([]);
  expect(parseReceiptItems(page, page.replace("11,00", "12,00"))).toEqual([]);
  const rows = parseReceiptItems(page, page.replace("7°", "7"));
  expect(rows).toHaveLength(2);
  expect(rows[0]?.order_number).toBe("505050");
  for (const row of rows) expect(row.price).toBeUndefined();
});
