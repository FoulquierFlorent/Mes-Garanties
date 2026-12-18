import { describe, expect, it } from "vitest";
import { findTotal, parseReceipt, parseReceiptItems } from "@/lib/scan";

describe("Montants des justificatifs français", () => {
  it.each([" ", "\u00a0", "\u202f", "\u2009", ".", ""])(
    "conserve les milliers avec le séparateur %j",
    (sep) => {
      expect(findTotal(`Total TTC : 1${sep}234,99 €`)).toBe("1234.99");
    },
  );

  it("reconnaît le format français produit par Intl, même sous le libellé", () => {
    const price = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(
      12345.67,
    );
    expect(findTotal(`Net à payer\r\n${price}`)).toBe("12345.67");
    expect(findTotal("Total TTC\n1\u202f234\u202f567,89 EUR")).toBe("1234567.89");
  });

  it("préserve date, référence et numéro de modèle près du montant", () => {
    const fields = parseReceipt(
      "Darty\nFacture n° FR-2026-0082\nDate d’achat : 16/12/2026\nTélévision Sony 55 1\u202f234,99 €\nTOTAL TTC : 1\u202f234,99 €",
    );
    expect(fields).toMatchObject({
      name: "Télévision Sony 55",
      invoice_number: "FR-2026-0082",
      purchase_date: "2026-12-16",
      price: "1234.99",
    });
    expect(
      parseReceiptItems("Casque Sony WH-100 349,99 €\nTélévision Sony XR55 999,00 €"),
    ).toMatchObject([
      { name: "Casque Sony WH-100", price: "349.99" },
      { name: "Télévision Sony XR55", price: "999.00" },
    ]);
  });

  it("écarte une ligne ambiguë avec numéro de modèle et prix sur trois chiffres", () => {
    const rows = parseReceiptItems(
      "iPhone 15 999,00 €\nCasque Sony 89,00 €\nBouilloire Senya 49,00 €",
    );
    expect(rows.map((item) => item.price)).toEqual(["89.00", "49.00"]);
    expect(parseReceipt("iPhone 15 999,00 €").price).toBeUndefined();
    expect(findTotal("Total TTC 15 999,00 €")).toBe("15999.00");
  });

  it("respecte les limites des dates avec ou sans ponctuation", () => {
    expect(parseReceipt("Date d’achat : (2026-03-21)\nTotal TTC 1 199,00 €").purchase_date).toBe(
      "2026-03-21",
    );
    expect(parseReceipt("Réf. X21/03/2026\nTotal TTC 1 199,00 €").purchase_date).toBeUndefined();
    expect(parseReceipt("Date 21/03/26 ou 22/03/26").purchase_date).toBeUndefined();
  });

  it("sépare les articles du total et conserve leurs propres montants", () => {
    const rows = parseReceiptItems(
      "Darty\nTélévision Sony 1\u202f234,99 €\nBouilloire Senya 2\u00a0345,90 EUR\nTotal TTC 3\u202f580,89 €",
    );
    expect(rows.map(({ name, price }) => [name, price])).toEqual([
      ["Télévision Sony", "1234.99"],
      ["Bouilloire Senya", "2345.90"],
    ]);
  });

  it("ne confond pas une date ou une deuxième colonne avec le prix", () => {
    expect(findTotal("Total TTC du 04.12.2026")).toBeUndefined();
    expect(findTotal("Total TTC du 04/12/26 234,99 €")).toBe("234.99");
    expect(findTotal("Total TTC 1\u202f234,99 € 234,99 €")).toBeUndefined();
    expect(findTotal("Total TTC 123,40\nNet à payer 1\u202f123,40 EUR")).toBeUndefined();
    expect(findTotal("TOTAL TTC 1,234.99")).toBeUndefined();
    expect(findTotal("TOTAL TTC : -1\u202f234,99 €")).toBeUndefined();
  });

  it("ne reprend pas un montant explicitement en devise étrangère comme prix en euros", () => {
    expect(findTotal("Total TTC : 1\u202f234,99 USD")).toBeUndefined();
    expect(findTotal("TOTAL $1,234.99")).toBeUndefined();
    expect(findTotal("TOTAL TTC USD1\u202f234,99")).toBeUndefined();
    expect(findTotal("TOTAL TTC EUR1\u202f234,99")).toBe("1234.99");
    expect(findTotal("TOTAL TTC : 1\u202f234,99 EUR")).toBe("1234.99");
  });
});
