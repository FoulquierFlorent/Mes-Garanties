import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { BACKUP_LIMITS, buildDocumentBackup, validateBackupSelection, type BackupSource, type BackupFile } from "@/lib/document-backup";
import { buildInventoryCsv } from "@/lib/inventory-csv";
import type { Item } from "@/lib/items";

function item(id = "obj-1", name = "Téléviseur"): Item {
  return { id, name, category: "Électronique", brand: "Exemple", purchase_date: "2026-01-01", warranty_months: 24,
    store_warranty_years: 0, brand_warranty_years: 0, constructor_warranty_years: 0,
    extension_warranty_years: 0, repair_warranty_years: 0, repairs: [], warranty_details: {}, alerts: [],
    user_id: "private-profile-id", household_id: null, created_at: "2026-01-01T00:00:00Z",
    description: null, notes: null, order_date: null, order_number: null, price: null,
    receipt_summary: null, replacement_letter: null, return_notes: null, return_sent_date: null,
    return_status: "none", return_tracking: null, store: null };
}
const file = (name: string, size = 3): BackupFile => ({ name, size, isFolder: false });
const today = "2026-12-13";
const source = (files: BackupFile[] = [file("preuve.pdf")]): BackupSource => ({
  list: async (bucket, id, offset, limit) => bucket === "receipts" && id === "obj-1" ? files.slice(offset, offset + limit) : [],
  download: async () => new Blob(["abc"]),
});
async function openZip(blob: Blob) {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });
  return JSZip.loadAsync(buffer);
}

describe("copie de secours locale", () => {
  it("copies selected original bytes, inventory, item data and manifest without profile id", async () => {
    const fake = source();
    fake.list = vi.fn(fake.list);
    const result = await buildDocumentBackup([item()], fake, { today });
    expect(result.fileCount).toBe(1);
    expect(result.sourceBytes).toBe(3);
    const zip = await openZip(result.blob);
    const manifest = JSON.parse((await zip.file("sommaire.json")!.async("string")));
    expect(manifest.fileCount).toBe(1);
    expect(manifest.files[0].originalName).toBe("preuve.pdf");
    expect(await zip.file(manifest.files[0].path)!.async("string")).toBe("abc");
    expect(await zip.file("inventaire.csv")!.async("string")).toContain("Téléviseur");
    expect(await zip.file("objets.json")!.async("string")).not.toContain("private-profile-id");
    expect(fake.list).toHaveBeenCalledWith("item-photos", "obj-1", 0, 100);
  });
  it("includes photos and OCR sidecars with distinct paths", async () => {
    const fake: BackupSource = {
      list: async (bucket) => bucket === "receipts" ? [file("a.pdf"), file("a.pdf.ocr.txt")] : [file("a.pdf")],
      download: async () => new Blob(["abc"]),
    };
    const result = await buildDocumentBackup([item()], fake, { today });
    const zip = await openZip(result.blob);
    const manifest = JSON.parse(await zip.file("sommaire.json")!.async("string"));
    expect(manifest.files.map((f: {path:string}) => f.path)).toEqual(expect.arrayContaining([
      expect.stringContaining("/justificatifs/"), expect.stringContaining("/textes-extraits/"), expect.stringContaining("/photos/"),
    ]));
    expect(new Set(manifest.files.map((f: {path:string}) => f.path)).size).toBe(3);
  });
  it("paginates without losing the 101st file", async () => {
    const fake = source(Array.from({ length: 101 }, (_, index) => file("f" + index + ".pdf")));
    fake.list = vi.fn(fake.list);
    const result = await buildDocumentBackup([item()], fake, { today });
    expect(result.fileCount).toBe(101);
    expect(fake.list).toHaveBeenCalledWith("receipts", "obj-1", 100, 100);
  });
  it("refuses an oversized selection before downloading", async () => {
    const fake = source([file("big.pdf", BACKUP_LIMITS.bytes + 1)]);
    fake.download = vi.fn(fake.download);
    await expect(buildDocumentBackup([item()], fake, { today })).rejects.toMatchObject({ code: "limit" });
    expect(fake.download).not.toHaveBeenCalled();
  });
  it("refuses unknown sizes and nested paths", async () => {
    await expect(buildDocumentBackup([item()], source([{name:"a",size:null,isFolder:false}]), { today })).rejects.toMatchObject({ code: "size" });
    await expect(buildDocumentBackup([item()], source([file("../bad.pdf")]), { today })).rejects.toMatchObject({ code: "listing" });
  });
  it("does not return an archive when a download fails or changes size", async () => {
    const fake = source();
    fake.download = async () => { throw Error("not found"); };
    await expect(buildDocumentBackup([item()], fake, { today })).rejects.toMatchObject({ code: "download" });
    fake.download = async () => new Blob(["different"]);
    await expect(buildDocumentBackup([item()], fake, { today })).rejects.toMatchObject({ code: "changed" });
  });
  it("supports cancellation and rejects duplicate or unsafe item selection", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(buildDocumentBackup([item()], source(), { today, signal: controller.signal })).rejects.toMatchObject({ code: "cancelled" });
    expect(() => validateBackupSelection(["a", "a"])).toThrow();
    expect(() => validateBackupSelection(["../a"])).toThrow();
  });
  it("neutralizes spreadsheet formulas in inventory fields", () => {
    const csv = buildInventoryCsv([item("obj-1", '=HYPERLINK("https://example.test")')], today);
    expect(csv).toContain("'=HYPERLINK(");
    expect(buildInventoryCsv([item("obj-1", "  +1")], today)).toContain("'  +1");
  });
});
