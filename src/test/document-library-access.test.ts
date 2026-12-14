import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), query: vi.fn(), gt: vi.fn(), list: vi.fn(), download: vi.fn(), validate: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: mocks.getUser, getSession: mocks.getSession },
  from: () => ({ select: () => ({ order: () => ({ limit: () => Object.assign(mocks.query(), { gt: mocks.gt }) }) }) }),
  storage: { from: () => ({ list: mocks.list, download: mocks.download }) },
} }));
vi.mock("@/lib/document-backup-access", () => ({ validateBackupAccess: mocks.validate }));
import { downloadLibraryEntry, loadLibraryPage, validateLibraryFolders } from "@/lib/document-library-access";
import type { LibraryEntry } from "@/lib/document-library";

const item = (id: string) => ({ id, user_id: "user-1", name: "Exemple", category: "Autre", purchase_date: "2020-01-01", warranty_months: 24, warranty_details: {}, repairs: [], household_id: null });
const entry: LibraryEntry = {
  item: { id: "item-1", access: {id:"item-1",user_id:"user-1",household_id:null}, name: "Exemple", category: "Autre", brand: null, store: null, purchaseDate: "2020-01-01", orderNumber: null, shared: false, coverage: "expired" },
  storageName: "facture.pdf", name: "facture.pdf", kind: "pdf", size: 3,
};
describe("accès réel du client à la bibliothèque (transport simulé)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } }, error: null });
    mocks.query.mockImplementation(() => Promise.resolve({ data: [item("item-1")], error: null }));
    mocks.gt.mockResolvedValue({ data: [item("item-2")], error: null });
    mocks.list.mockResolvedValue({ data: [{ id: "file-1", name: "facture.pdf", metadata: { size: 3 } }], error: null });
    mocks.validate.mockResolvedValue(undefined);
    mocks.download.mockResolvedValue({ data: new Blob(["abc"]), error: null });
  });
  it("loads an expired item's documents and validates current access before returning", async () => {
    const result = await loadLibraryPage();
    expect(result.owner).toBe("user-1");
    expect(result.folders[0]?.entries[0]?.name).toBe("facture.pdf");
    expect(result.folders[0]?.item.coverage).toBe("expired");
    expect(mocks.validate).toHaveBeenCalledWith("user-1", ["item-1"], undefined, [entry.item.access]);
    expect(mocks.list).toHaveBeenCalledWith("item-1", { limit: 100, offset: 0, sortBy: { column: "name", order: "asc" } });
  });
  it("pages only the first 20 items and returns a keyset cursor", async () => {
    mocks.query.mockImplementation(() => Promise.resolve({ data: Array.from({ length: 21 }, (_, i) => item("i-" + String(i).padStart(2, "0"))), error: null }));
    const first = await loadLibraryPage();
    expect(first.folders).toHaveLength(20);
    expect(first.nextCursor).toBe("i-19");
    const next = await loadLibraryPage({ owner: "user-1", cursor: "i-19" });
    expect(mocks.gt).toHaveBeenCalledWith("id", "i-19");
    expect(next.folders[0]?.item.id).toBe("item-2");
  });
  it("does not list a page for another account", async () => {
    await expect(loadLibraryPage({ owner: "user-2" })).rejects.toMatchObject({ code: "access" });
    expect(mocks.query).not.toHaveBeenCalled();
  });
  it("rejects a page whose object access disappeared during loading", async () => {
    mocks.validate.mockRejectedValue({ code: "access" });
    await expect(loadLibraryPage()).rejects.toMatchObject({ code: "access" });
  });
  it("validates access before and after retrieving original bytes", async () => {
    expect((await downloadLibraryEntry("user-1", entry)).size).toBe(3);
    expect(mocks.validate).toHaveBeenCalledTimes(2);
    expect(mocks.validate).toHaveBeenNthCalledWith(1,"user-1",["item-1"],undefined,[entry.item.access]);
    expect(mocks.validate).toHaveBeenNthCalledWith(2,"user-1",["item-1"],undefined,[entry.item.access]);
    expect(mocks.download).toHaveBeenCalledWith("item-1/facture.pdf");
  });
  it("never downloads on access denial and never releases a blob if revalidation fails", async () => {
    mocks.validate.mockRejectedValueOnce({ code: "access" });
    await expect(downloadLibraryEntry("user-1", entry)).rejects.toMatchObject({ code: "access" });
    expect(mocks.download).not.toHaveBeenCalled();
    mocks.validate.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ code: "access" });
    await expect(downloadLibraryEntry("user-1", entry)).rejects.toMatchObject({ code: "access" });
    expect(mocks.download).toHaveBeenCalledTimes(1);
  });
  it("rechecks every previously displayed folder with its scope snapshot",async()=>{
    const first=await loadLibraryPage();
    mocks.validate.mockClear();
    await validateLibraryFolders("user-1",first.folders);
    expect(mocks.validate).toHaveBeenCalledWith("user-1",["item-1"],undefined,[entry.item.access]);
    mocks.validate.mockRejectedValueOnce({code:"access"});
    await expect(validateLibraryFolders("user-1",first.folders)).rejects.toMatchObject({code:"access"});
  });
  it("does not return changed-size originals from a stale library entry",async()=>{
    mocks.download.mockResolvedValue({data:new Blob(["changed"]),error:null});
    await expect(downloadLibraryEntry("user-1",entry)).rejects.toMatchObject({code:"changed"});
  });
  it("refuses path traversal and derived OCR files", async () => {
    await expect(downloadLibraryEntry("user-1", { ...entry, storageName: "../another.pdf" })).rejects.toMatchObject({ code: "selection" });
    await expect(downloadLibraryEntry("user-1", { ...entry, storageName: "facture.pdf.ocr.txt" })).rejects.toMatchObject({ code: "selection" });
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
