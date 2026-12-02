import { describe, expect, it } from "vitest";
import { extractPdfTextFromBytes, readLocalReceiptPdf } from "@/lib/receipt-pdf";
import { parseReceipt } from "@/lib/scan";

function makePlainPdf(lines: string[]): Uint8Array {
  const ops = lines.map((l, i) => `${i === 0 ? "" : "T* "}(${l.replace(/([()\\])/g, "\\$1")}) Tj`).join("\n");
  const stream = `BT\n/F1 12 Tf\n${ops}\nET`;
  const pdf = `%PDF-1.4\n1 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe("lecture PDF locale dans le navigateur", () => {
  it("extrait le texte d'une facture PDF non compressée et alimente parseReceipt", async () => {
    const bytes = makePlainPdf([
      "Boulanger",
      "Facture n FA-2026-901",
      "Date d'achat : 15/10/2026",
      "Moulinex Cookeo Touch Wifi",
      "Total TTC : 349,99 EUR",
    ]);
    const text = await extractPdfTextFromBytes(bytes);
    expect(text).toContain("Boulanger");
    expect(text).toContain("FA-2026-901");
    const parsed = parseReceipt(text);
    expect(parsed.store).toBe("Boulanger");
    expect(parsed.brand).toBe("Moulinex");
    expect(parsed.order_number).toBe("FA-2026-901");
    expect(parsed.purchase_date).toBe("2026-10-15");
    expect(parsed.price).toBe("349.99");
  });

  it("lit un fichier PDF localement via readLocalReceiptPdf hors iOS natif", async () => {
    const bytes = makePlainPdf(["Darty", "Date d'achat : 02/12/2026", "Dyson V15 Detect", "TOTAL 599,00 EUR"]);
    const file = new File([new Uint8Array(bytes)], "facture-dyson.pdf", { type: "application/pdf" });
    const result = await readLocalReceiptPdf(file);
    expect(result.incomplete).toBe(false);
    expect(result.text).toContain("Dyson V15 Detect");
  });

  it("retourne incomplete=true pour un fichier non PDF sans planter", async () => {
    const file = new File(["not-a-pdf"], "vide.pdf", { type: "application/pdf" });
    const result = await readLocalReceiptPdf(file);
    expect(result).toEqual({ text: "", incomplete: true });
  });
});