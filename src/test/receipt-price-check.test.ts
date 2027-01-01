import { expect, it } from "vitest";
import { parseReceiptItems } from "@/lib/scan";

const ticket = "TOTAL ALIMENTAIRE 14.17€\n7° POELE 24 CH 35.99€\n7 POELE 28 CH 38.99€\nTOTAL NON ALIMENTAIRE 14.38€\n5 ARTICLES TOTAL A PAYER 09.15€";
const other = ticket.replace("7°", "7").replaceAll(".", ",");
it("keeps corroborated individual amounts despite two impossible subtotals", () => {
  expect(parseReceiptItems(ticket, other).map(i => i.price)).toEqual(["35.99", "38.99"]);
});
it("withholds unverified amounts and never substitutes the basket total", () => {
  for (const alternate of [undefined, other.replace("35,99", "37,99"), other.replace("24 CH", "26 CH"),
    other + "\nREMISE 5,00", "RETOUR\n" + other, other + "\n" + other,
    other.replace("14,38", "40,00"), other.replace("TOTAL ALIMENTAIRE", "XXX")]) {
    expect(parseReceiptItems(ticket, alternate).some(i => !!i.price)).toBe(false);
  }
  expect(parseReceiptItems(ticket + "\n" + ticket).some(i => !!i.price)).toBe(false);
  expect(parseReceiptItems(ticket.replace("14.38", "74.98")).map(i => i.price)).toEqual(["35.99", "38.99"]);
});
