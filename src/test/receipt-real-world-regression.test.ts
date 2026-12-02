import { describe, expect, it } from "vitest";
import { parseReceipt, parseReceiptItems, shortenProductTitle } from "@/lib/scan";

describe("receipt regression from staging feedback", () => {
  it("recognizes Tineco and a written French purchase date", () => {
    const result = parseReceipt("Amazon\nDate d'achat : 2 décembre 2026\nTineco FLOOR ONE i7 HotWash Aspirateur\nTOTAL 229,99 €");
    expect(result.brand).toBe("Tineco");
    expect(result.purchase_date).toBe("2026-12-02");
    expect(result.price).toBe("229.99");
  });
  it("rejects impossible written calendar dates", () => {
    expect(parseReceipt("Date d'achat : 31 février 2026").purchase_date).toBeUndefined();
  });

  it("conserve le numéro de facture et privilégie la date réelle de commande", () => {
    const text = [
      "Boulanger",
      "N° de commande : CMD-2026-111",
      "Date de commande : 10/11/2026",
      "Facture n° FA-2026-888",
      "Date de facture : 14/11/2026",
      "Shark Detect Pro Aspirateur",
      "Sous-total HT : 249,17 €",
      "TVA : 49,83 €",
      "Total TTC : 299,00 €",
    ].join("\n");
    const result = parseReceipt(text);
    expect(result.order_number).toBe("FA-2026-888");
    expect(result.purchase_date).toBe("2026-11-10");
    expect(result.purchase_order_number).toBe("CMD-2026-111");
    expect(result.order_date).toBe("2026-11-14");
    expect(result.brand).toBe("Shark");
    expect(result.price).toBe("299.00");
  });

  it("extrait code article et numéro de série et raccourcit les titres trop longs", () => {
    const longTitle = "Tineco FLOOR ONE i7 HotWash Aspirateur Laveur Sans Fil Eau Chaude 85°C Auto-Nettoyage Intelligent Batterie Longue Durée";
    const text = [
      "Amazon",
      "Date d'achat : 2 décembre 2026",
      longTitle,
      "Code article : TIN-I7-HW",
      "S/N : SN99887766",
      "TOTAL 229,99 €",
    ].join("\n");
    const result = parseReceipt(text);
    expect(result.product_reference).toBe("TIN-I7-HW");
    expect(result.serial_number).toBe("SN99887766");
    expect(result.name).toBeDefined();
    expect(result.name!.length).toBeLessThanOrEqual(65);
    expect(result.name).toContain("Tineco FLOOR ONE i7");
    expect(shortenProductTitle("Dyson V15 Detect")).toBe("Dyson V15 Detect");
  });
});

describe("Explicit receipt totals", () => {
  it("uses an isolated amount following an explicit TTC label", () => {
    expect(parseReceipt("Aspirateur Dyson\nTotal HT : 100,00\nTotal TTC\n120,00 €").price).toBe("120.00");
  });
  it("does not choose between conflicting payable totals", () => {
    expect(parseReceipt("Total TTC : 120,00\nNet à payer : 150,00").price).toBeUndefined();
  });
  it("excludes an estimated delivery date", () => {
    expect(parseReceipt("Date de livraison prévue : 04/12/2026").purchase_date).toBeUndefined();
  });
});

describe("Book invoice layout", () => {
  it("uses the item TTC price rather than shipping-inclusive total and keeps ISBN", () => {
    const fields = parseReceipt("FNAC DIRECT\nCOMMANDE : CMD12345\nDu : 26/08/23\nFACTURE/INVOICE : 735000123\nDu : 28/08/23\nTVA EAN Référence Quantité Libellé Prix Unitaire Net HT Prix Unitaire Net TTC Montant Net HT\n1 9780306406157 5064000 1 Livre de physique / Panini Comics 19.90 € 20.99 € 19.90 €\nTotal TTC 21.00 €");
    expect(fields).toMatchObject({name:"Livre de physique",brand:"Panini Comics",store:"Fnac",product_reference:"9780306406157",price:"20.99",purchase_date:"2023-08-26",order_date:"2023-08-28",invoice_number:"735000123",purchase_order_number:"CMD12345"});
  });
});

describe("Printed PDF tables with anonymized document identifiers",()=>{
  it("uses the numeric VAT table rather than requiring a percent sign on the rate",()=>{
    const fields = parseReceiptItems([
      "Wurth MODYF France",
      "N° facture : 00812345",
      "Erstein, le 17.07.2023 Page 1 de 1",
      "Réf. Article Désignation Quantité Unité PU HT brut PU HT net Montant HT",
      "Notre commande : 200000123 du 14.07.2023",
      "A12345 PANTALON CLASSIC GRIS S 1,00 pc. 20,83 20,83 20,83",
      "A12346 PANTALON CLASSIC NOIR S 1,00 pc. 20,83 20,83 20,83",
      "B12345 CHAUSS. BASSES CARBON 1,00 pc. 67,31 67,31 67,31",
      "290 S1PL SR ESD MARINE 42",
      "C12345 TEE-SHIRT JOB NOIR M 2,00 pc. 5,31 5,31 10,62",
      "TVA (%) Montant HT Montant TVA",
      "20,00 119,59 23,92",
      "Montant HT Frais Remise totale Total HT Montant TVA TOTAL TTC",
      "119,59 0,00 0,00 119,59 23,92 143,51 EUR",
    ].join("\n"));
    expect(fields).toHaveLength(5);
    expect(fields.map(f=>f.price)).toEqual(["25.00","25.00","80.77","6.37","6.37"]);
    expect(fields[2]?.name).toContain("290 S1PL");
    expect(fields[2]).toMatchObject({store:"MODYF",purchase_date:"2023-07-14",order_date:"2023-07-17",invoice_number:"00812345",purchase_order_number:"200000123",product_reference:"B12345"});
  });
  it("reads a retail receipt code and item TTC printed on the preceding row",()=>{
    const fields = parseReceipt([
      "BOULANGER",
      "FACTURE F905 QE12345-26/003 du 01.12.2026 14:38 P 1/1",
      "REFERENCE DE L'ACHAT CODE Qté P.U.TTC T.TVA TOTAL TTC",
      "Encaissé au nom et pour le compte de 0000123456 1 29,99 0,00 29,99",
      "BOUILLOIRE À TEMPÉRATURE RÉGLABLE SENYA",
      "TOTAL TTC (Euros) 29,99",
    ].join("\n"));
    expect(fields).toMatchObject({name:"BOUILLOIRE À TEMPÉRATURE RÉGLABLE SENYA",brand:"Senya",store:"Boulanger",price:"29.99",product_reference:"0000123456",invoice_number:"F905 QE12345-26/003",purchase_date:"2026-12-01"});
  });
});
