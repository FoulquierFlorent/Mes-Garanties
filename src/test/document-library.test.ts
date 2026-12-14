import { describe, expect, it, vi } from "vitest";
import { collectLibraryFolder, filterLibrary, libraryFileType, libraryItem, mergeLibraryFolders, LIBRARY_FILE_PAGE, LIBRARY_MAX_FILE_PAGES, type LibraryFile, type LibraryItem } from "@/lib/document-library";
import type { Item } from "@/lib/items";

const summary: LibraryItem = {
  id: "obj-1", access: {id:"obj-1",user_id:"user-1",household_id:"household-1"}, name: "Téléviseur", category: "Électronique", brand: "Exemple", store: "Darty",
  purchaseDate: "2020-01-01", orderNumber: "FACT-123", shared: true, coverage: "expired",
};
const file = (name: string, id: string | null = name): LibraryFile => ({ name, id, size: 12 });

describe("bibliothèque de justificatifs", () => {
  it("includes the originals of expired items, but not OCR sidecars or placeholders", async () => {
    const folder = await collectLibraryFolder(summary, async () => [
      file("1767225600000-facture.pdf"), file("1767225600000-facture.pdf.ocr.txt"), file(".emptyFolderPlaceholder", null), file("photo.heic"),
    ]);
    expect(folder.complete).toBe(true);
    expect(folder.entries.map((entry) => entry.name)).toEqual(["facture.pdf", "photo.heic"]);
    expect(filterLibrary(folder.entries, "televiseur fact-123", "pdf", "expired")).toHaveLength(1);
    expect(filterLibrary(folder.entries, "DARTY", "image", "expired")).toHaveLength(1);
    expect(filterLibrary(folder.entries, "", "all", "active")).toHaveLength(0);
  });
  it("reads beyond the first page", async () => {
    const all = Array.from({ length: 101 }, (_, index) => file("f" + index + ".pdf"));
    const list = vi.fn(async (offset: number, limit: number) => all.slice(offset, offset + limit));
    const folder = await collectLibraryFolder(summary, list);
    expect(folder.entries).toHaveLength(101);
    expect(folder.complete).toBe(true);
    expect(list).toHaveBeenCalledWith(100, 100);
  });
  it("reports partial results when a later listing fails", async () => {
    const folder = await collectLibraryFolder(summary, async (offset) => {
      if (offset > 0) throw Error("offline");
      return Array.from({ length: 100 }, (_, index) => file("f" + index + ".pdf"));
    });
    expect(folder.entries).toHaveLength(100);
    expect(folder.complete).toBe(false);
  });
  it("does not interpret missing storage access as an empty verified folder", async () => {
    const folder = await collectLibraryFolder(summary, async () => { throw Error("forbidden"); });
    expect(folder.entries).toEqual([]);
    expect(folder.complete).toBe(false);
  });
  it("flags unexpected nested paths and duplicate entries", async () => {
    const folder = await collectLibraryFolder(summary, async () => [file("../bad.pdf"), file("dir", null), file("a.pdf"), file("a.pdf")]);
    expect(folder.complete).toBe(false);
    expect(folder.entries.map((entry) => entry.name)).toEqual(["a.pdf"]);
  });
  it("flags the safety cap rather than pretending to list every file", async () => {
    const folder = await collectLibraryFolder(summary, async (offset, limit) => Array.from({ length: limit }, (_, index) => file("f" + (offset + index) + ".pdf")));
    expect(folder.entries).toHaveLength(LIBRARY_FILE_PAGE * LIBRARY_MAX_FILE_PAGES);
    expect(folder.complete).toBe(false);
  });
  it("propagates cancellation", async () => {
    await expect(collectLibraryFolder(summary, async () => [], () => { throw Error("cancelled"); })).rejects.toThrow("cancelled");
  });
  it("replaces a previously loaded folder on refresh without duplicates", async () => {
    const old = await collectLibraryFolder(summary, async () => [file("a.pdf")]);
    const fresh = await collectLibraryFolder(summary, async () => [file("b.pdf")]);
    expect(mergeLibraryFolders([old], [fresh])).toEqual([fresh]);
  });
  it("keeps an item without a known deadline discoverable", () => {
    const raw = { id: "obj-1", user_id:"user-1", name: "Objet offert", category: "Autre", purchase_date: "2020-01-01", warranty_months: 0, warranty_details: {}, repairs: [], household_id: null } as unknown as Item;
    expect(libraryItem(raw, "2026-12-13").coverage).toBe("unknown");
    expect(libraryFileType("ticket.HEIC")).toBe("image");
    expect(libraryFileType("document.docx")).toBe("other");
  });
});
