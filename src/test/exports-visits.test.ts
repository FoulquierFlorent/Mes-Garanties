// @vitest-environment node
import { expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { receiptNamesForExport } from "@/lib/export-pages";
import { makeInsurancePdf } from "@/lib/insurance-pdf";
import { makeReceiptsZip, buildAccountingCsv } from "@/lib/accounting-export";
import { visitError } from "@/lib/maintenance";
import type { Item } from "@/lib/items";
const item = {
  id: "object",
  name: "Vélo",
  user_id: "person",
  category: "Sport",
  purchase_date: "2025-01-01",
  warranty_months: 24,
  price: 200,
} as Item;
it("exports 51 originals despite 51 OCR sidecars in PDF, ZIP and CSV", async () => {
  const entries = Array.from({ length: 51 }, (_, i) => [
    { name: i + ".pdf" },
    { name: i + ".pdf.ocr.txt" },
  ]).flat();
  const receiptNames = await receiptNamesForExport(async ({ offset, limit }) => ({
    data: entries.slice(offset, offset + limit),
    error: null,
  }));
  expect(receiptNames).toHaveLength(51);
  expect(buildAccountingCsv([{ item, memberName: "Test", receiptNames }])).toContain(';"51";');
  const source = await PDFDocument.create();
  source.addPage();
  const blob = new Blob([(await source.save()) as BlobPart], { type: "application/pdf" });
  const receipts = receiptNames.map((name) => ({
    name,
    itemName: item.name,
    itemId: item.id,
    blob,
  }));
  const archive = await JSZip.loadAsync(await (await makeReceiptsZip(receipts)).arrayBuffer());
  expect(Object.keys(archive.files)).toHaveLength(52);
  expect(await archive.file("051-Velo-50.pdf")?.async("uint8array")).toEqual(
    new Uint8Array(await blob.arrayBuffer()),
  );
  const pdf = await makeInsurancePdf({
    items: [item],
    owner: "Test",
    today: "2026-01-01",
    names: {},
    receipts,
  });
  expect((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount()).toBe(52);
});
it("refuses a partial list and unreadable attachments", async () => {
  await expect(receiptNamesForExport(async () => ({ data: null, error: true }))).rejects.toThrow();
  await expect(
    makeInsurancePdf({
      items: [item],
      owner: "Test",
      names: {},
      today: "2026-01-01",
      receipts: [{ itemId: item.id, name: "piece.webp", blob: new Blob(["invalid"]) }],
    }),
  ).rejects.toThrow("annexe_illisible");
});
it("accepts full coverage and rejects invisible expenses", () => {
  expect(visitError("2026-01-01", "", "0", "120", "2026-01-02")).toBeNull();
  expect(visitError("", "", "40", "", "2026-01-02")).toBeTruthy();
  expect(visitError("", "2026-02-01", "40", "", "2026-01-02")).toBeTruthy();
  expect(visitError("", "2026-02-01", "", "", "2026-01-02")).toBeNull();
});
