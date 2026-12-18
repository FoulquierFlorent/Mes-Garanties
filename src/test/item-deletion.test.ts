import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAuthorizedItem } from "@/lib/item-deletion.server";

const storage = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { storage } }));

const id = "80892048-2c56-479d-bf8a-0d837bc91076";
const file = (name: string) => ({ name, id: "file-id" });
const deleted = vi.fn();
const select = vi.fn(() => ({ maybeSingle: deleted }));
const eq = vi.fn(() => ({ select }));
const del = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ delete: del }));
const client = { from } as unknown as Parameters<typeof deleteAuthorizedItem>[0];
const list = vi.fn();
const remove = vi.fn();
const empty = { data: [], error: null };

describe("Suppression des pièces d’un objet", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleted.mockReset().mockResolvedValue({ data: { id }, error: null });
    list.mockReset().mockResolvedValue(empty);
    remove.mockReset().mockResolvedValue(empty);
    storage.from.mockReset().mockReturnValue({ list, remove });
  });

  it.each([
    { data: null, error: { code: "23503" } },
    { data: null, error: null },
    { data: { id: "autre" }, error: null },
    { data: { id }, error: { code: "unconfirmed" } },
  ])("aucun nettoyage sans accusé de suppression exact %j", async (response) => {
    deleted.mockResolvedValueOnce(response);
    expect(await deleteAuthorizedItem(client, id)).toEqual({
      deleted: false,
      fileCleanupWarning: false,
    });
    expect(storage.from).not.toHaveBeenCalled();
  });

  it("ne touche à aucun fichier si la réponse de la base se perd", async () => {
    deleted.mockRejectedValueOnce(new Error("network"));
    await expect(deleteAuthorizedItem(client, id)).rejects.toThrow("network");
    expect(storage.from).not.toHaveBeenCalled();
  });

  it("attend le retour de la fiche avant de vider seulement ses deux dossiers", async () => {
    deleted.mockImplementationOnce(async () => {
      expect(storage.from).not.toHaveBeenCalled();
      return { data: { id }, error: null };
    });
    list
      .mockResolvedValueOnce({
        data: [file("facture.pdf"), file("facture.pdf.ocr.txt")],
        error: null,
      })
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ data: [file("photo.jpg")], error: null });
    expect(await deleteAuthorizedItem(client, id)).toEqual({
      deleted: true,
      fileCleanupWarning: false,
    });
    expect(from).toHaveBeenCalledWith("items");
    expect(eq).toHaveBeenCalledWith("id", id);
    expect(select).toHaveBeenCalledWith("id");
    expect(storage.from.mock.calls).toEqual([["receipts"], ["item-photos"]]);
    expect(remove.mock.calls).toEqual([
      [[`${id}/facture.pdf`, `${id}/facture.pdf.ocr.txt`]],
      [[`${id}/photo.jpg`]],
    ]);
    expect(list).toHaveBeenCalledTimes(4);
  });

  it("traite plus de cent fichiers sans décaler la page", async () => {
    const files = Array.from({ length: 205 }, (_, i) => file(`ticket-${i}.pdf`));
    list.mockImplementation(async () => ({ data: files.slice(0, 100), error: null }));
    remove.mockImplementation(async (paths: string[]) => {
      expect(paths).toEqual(files.slice(0, 100).map((f) => `${id}/${f.name}`));
      return { error: null, data: files.splice(0, paths.length) };
    });
    const result = await deleteAuthorizedItem(client, id);
    expect(result).toEqual({ deleted: true, fileCleanupWarning: false });
    expect(files).toHaveLength(0);
    expect(remove).toHaveBeenCalledTimes(3);
    expect(list).toHaveBeenCalledWith(id, expect.objectContaining({ limit: 100, offset: 0 }));
  });

  it.each(["../autre", "/autre", "sous/dossier", "a\\b", ".", "..", ""])(
    "refuse un chemin hors dossier %j",
    async (path) => {
      list.mockResolvedValueOnce({ data: [file(path)], error: null });
      expect((await deleteAuthorizedItem(client, id)).fileCleanupWarning).toBe(true);
      expect(remove).not.toHaveBeenCalled();
    },
  );

  it("réessaie une erreur de stockage sans répéter la suppression de fiche", async () => {
    list.mockRejectedValueOnce(new Error("network"));
    expect(await deleteAuthorizedItem(client, id)).toEqual({
      deleted: true,
      fileCleanupWarning: false,
    });
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("signale un stockage en panne et essaie aussi le second dossier", async () => {
    list.mockResolvedValue({ data: null, error: { code: "storage_unavailable" } });
    expect(await deleteAuthorizedItem(client, id)).toEqual({
      deleted: true,
      fileCleanupWarning: true,
    });
    expect(storage.from.mock.calls).toEqual([["receipts"], ["item-photos"]]);
    expect(remove).not.toHaveBeenCalled();
  });

  it("ne rapporte pas de succès complet si les fichiers restent malgré le retour du stockage", async () => {
    list.mockResolvedValue({ data: [file("facture.pdf")], error: null });
    expect(await deleteAuthorizedItem(client, id)).toEqual({
      deleted: true,
      fileCleanupWarning: true,
    });
    expect(list.mock.calls.length).toBeLessThan(9);
  });
});
