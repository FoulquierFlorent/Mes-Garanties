import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn(), deleteEq: vi.fn(), result: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ list: mocks.list, remove: mocks.remove }) },
    from: () => ({ delete: () => ({ eq: mocks.deleteEq }) }),
  },
}));
import { deleteItemWithFiles } from "@/lib/item-deletion";

describe("suppression prudente des fiches", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.deleteEq.mockReturnValue({ select: () => ({ maybeSingle: mocks.result }) });
  });
  it("ne supprime jamais automatiquement un justificatif", async () => {
    mocks.list.mockResolvedValueOnce({ data: [{ name: "facture.pdf" }], error: null });
    expect(await deleteItemWithFiles("objet-1")).toEqual({ deleted: false, reason: "attachments" });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.deleteEq).not.toHaveBeenCalled();
  });
  it("conserve également une fiche contenant une photo", async () => {
    mocks.list.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: [{ name: "photo.jpg" }], error: null });
    expect(await deleteItemWithFiles("objet-1")).toEqual({ deleted: false, reason: "attachments" });
    expect(mocks.deleteEq).not.toHaveBeenCalled();
  });
  it("refuse la suppression si le stockage est inaccessible", async () => {
    mocks.list.mockResolvedValue({ data: null, error: new Error("storage") });
    expect(await deleteItemWithFiles("objet-1")).toEqual({ deleted: false, reason: "storage_unavailable" });
    expect(mocks.deleteEq).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("supprime une fiche vide et exige la confirmation de la ligne", async () => {
    mocks.list.mockResolvedValue({ data: [{ name: ".emptyFolderPlaceholder" }], error: null });
    mocks.result.mockResolvedValue({ data: { id: "objet-1" }, error: null });
    expect(await deleteItemWithFiles("objet-1")).toEqual({ deleted: true });
    expect(mocks.deleteEq).toHaveBeenCalledWith("id", "objet-1");
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("ne signale pas de succès si aucune ligne n'a été supprimée", async () => {
    mocks.list.mockResolvedValue({ data: [], error: null });
    mocks.result.mockResolvedValue({ data: null, error: null });
    expect(await deleteItemWithFiles("objet-1")).toEqual({ deleted: false, reason: "delete_failed" });
  });
});
