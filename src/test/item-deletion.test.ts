import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminFrom: vi.fn(),
  fromBucket: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
  post: vi.fn(),
  check: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mocks.adminFrom, storage: { from: mocks.fromBucket } },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      inputValidator: (validate: (value: unknown) => unknown) => ({
        handler: (fn: (value: unknown) => unknown) => async (input: { data: unknown }) =>
          fn({ context: { supabase: { from: mocks.from } }, data: validate(input.data) }),
      }),
    }),
  }),
}));

import { deleteItemWithFiles } from "@/lib/item-deletion";
import { deleteAccountItems } from "@/lib/item-deletion.server";

const id = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const remove = () => deleteItemWithFiles({ data: { itemId: id, confirmed: true } });
const empty = { data: [], error: null };
const files = (...names: string[]) => ({
  data: names.map((name) => ({ name, id: name + "-id" })),
  error: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: mocks.post,
  });
  mocks.post.mockResolvedValue({ data: { id }, error: null });
  mocks.adminFrom.mockReturnValue({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: mocks.check,
  });
  mocks.check.mockResolvedValue({ data: null, error: null });
  mocks.fromBucket.mockReturnValue({ list: mocks.list, remove: mocks.remove });
  mocks.list.mockResolvedValue(empty);
  mocks.remove.mockImplementation(async (paths: string[]) => files(...paths));
});

describe("suppression authentifiée d’un objet", () => {
  it.each([
    { itemId: "../ailleurs", confirmed: true },
    { itemId: id },
    { itemId: id, confirmed: false },
  ])("rejette une demande invalide ou non confirmée", async (data) => {
    await expect(
      deleteItemWithFiles({ data: data as { itemId: string; confirmed: true } }),
    ).rejects.toThrow();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });

  it.each([
    { data: null, error: { code: "403" } },
    { data: null, error: null },
    { data: { id: other }, error: null },
  ])("aucun stockage si la suppression est refusée, vide ou inattendue", async (result) => {
    mocks.post.mockResolvedValue(result);
    expect(await remove()).toEqual({ deleted: false, fileCleanupWarning: false });
    expect(mocks.adminFrom).not.toHaveBeenCalled();
    expect(mocks.fromBucket).not.toHaveBeenCalled();
  });

  it("ne retire que les fichiers du bon objet après les deux contrôles", async () => {
    mocks.list
      .mockResolvedValueOnce(files("facture.pdf", "facture.pdf.ocr.txt"))
      .mockResolvedValueOnce(files("contrat.pdf"))
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(files("photo.jpg"));
    expect(await remove()).toEqual({ deleted: true, fileCleanupWarning: false });
    const mutation = mocks.from.mock.results[0]!.value;
    expect(mocks.from).toHaveBeenCalledWith("items");
    expect(mutation.delete).toHaveBeenCalledOnce();
    expect(mutation.eq).toHaveBeenCalledWith("id", id);
    expect(mutation.select).toHaveBeenCalledWith("id");
    expect(mocks.post).toHaveBeenCalledBefore(mocks.check);
    expect(mocks.check).toHaveBeenCalledBefore(mocks.list);
    expect(mocks.fromBucket.mock.calls).toEqual([["receipts"], ["item-photos"]]);
    expect(mocks.list).toHaveBeenCalledWith(id, { limit: 100 });
    expect(mocks.remove.mock.calls).toEqual([
      [[id + "/facture.pdf", id + "/facture.pdf.ocr.txt"]],
      [[id + "/contrat.pdf"]],
      [[id + "/photo.jpg"]],
    ]);
  });

  it.each([
    { data: { id }, error: null },
    { data: null, error: { code: "offline" } },
  ])("ne touche rien si l’absence de la ligne est incertaine", async (result) => {
    mocks.check.mockResolvedValue(result);
    expect(await remove()).toEqual({ deleted: true, fileCleanupWarning: true });
    expect(mocks.fromBucket).not.toHaveBeenCalled();
  });

  it("un seul nettoyage lors de demandes concurrentes", async () => {
    mocks.post
      .mockResolvedValueOnce({ data: { id }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    mocks.list.mockResolvedValueOnce(files("recu.pdf"));
    const results = await Promise.all([remove(), remove()]);
    expect(results.filter((result) => result.deleted)).toHaveLength(1);
    expect(mocks.remove).toHaveBeenCalledOnce();
  });

  it.each([".", "..", "a/b", "..\\x", "%2Ffichier", ""])(
    "refuse un chemin imprévu %s",
    async (name) => {
      mocks.list.mockResolvedValueOnce(files(name));
      expect((await remove()).fileCleanupWarning).toBe(true);
      expect(mocks.remove).not.toHaveBeenCalled();
    },
  );

  it("signale un retrait partiel sans réessayer la suppression de la fiche", async () => {
    mocks.list.mockResolvedValueOnce(files("a", "b"));
    mocks.remove.mockResolvedValueOnce(files(id + "/a"));
    expect(await remove()).toEqual({ deleted: true, fileCleanupWarning: true });
    expect(mocks.post).toHaveBeenCalledOnce();
  });

  it("borne le travail en cas de réponse identique à chaque page", async () => {
    mocks.list.mockResolvedValue(files("a"));
    expect((await remove()).fileCleanupWarning).toBe(true);
    expect(mocks.remove).toHaveBeenCalledTimes(10);
  });
});

describe("suppression de compte", () => {
  it("ne retire aucun fichier si la base refuse les objets personnels", async () => {
    const query = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue({ data: null, error: {} }),
    };
    mocks.adminFrom.mockReturnValueOnce(query);
    await expect(deleteAccountItems("auteur", [id], [])).rejects.toThrow();
    expect(query.eq).toHaveBeenCalledWith("user_id", "auteur");
    expect(query.is).toHaveBeenCalledWith("household_id", null);
    expect(mocks.fromBucket).not.toHaveBeenCalled();
  });

  it("ne nettoie que les identifiants réellement renvoyés", async () => {
    const query = {
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue({ data: [{ id }], error: null }),
    };
    mocks.adminFrom.mockReturnValueOnce(query);
    await expect(deleteAccountItems("auteur", [id, other], [other])).rejects.toThrow();
    expect(query.or).toHaveBeenCalledWith("household_id.is.null,household_id.in.(" + other + ")");
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(mocks.list).not.toHaveBeenCalledWith(other, expect.anything());
  });
});
