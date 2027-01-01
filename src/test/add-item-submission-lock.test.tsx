import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import type { ScanFields } from "@/lib/scan";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  insertSingle: vi.fn(),
  uploadReceipt: vi.fn(),
  uploadPhotos: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useSuspenseQuery: (options: { queryKey: string[] }) => ({
      data: options.queryKey[0] === "items" ? [] : { active: null, choices: [], uid: "u1" },
    }),
  };
});
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({ options }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/hooks/useUserId", () => ({ useUserId: () => "u1" }));
vi.mock("@/components/ItemPhotos", () => ({ PhotoPicker: () => null, ItemThumbnail: () => null }));
vi.mock("@/components/ProductPhotoSuggestion", () => ({ ProductPhotoSuggestion: () => null }));
vi.mock("@/components/ReceiptScanner", () => ({
  ReceiptScanner: ({ onResult }: { onResult: (fields: ScanFields, file: File, text: string, remaining?: ScanFields[], additionalFiles?: File[]) => void }) => (
    <>
    <button
      type="button"
      onClick={() => onResult(
        { name: "Lampe", purchase_date: "2026-01-01" },
        new File(["%PDF-1.4"], "facture.pdf", { type: "application/pdf" }),
        "Facture fictive",
      )}
    >
      Simuler un ticket
    </button>
    <button type="button" onClick={() => {
      const photo = (n: number) => new File(["photo"], n + ".jpg", {type:"image/jpeg"});
      onResult({name:"Lampe",purchase_date:"2026-01-01"}, photo(1), "Ticket", [], [photo(2), photo(3)]);
    }}>Trois photos</button>
    </>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      insert: (value: unknown) => {
        mocks.insert(value);
        return { select: () => ({ single: mocks.insertSingle }) };
      },
    }),
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  },
}));
vi.mock("@/lib/receipt-upload", () => ({ uploadReceipt: mocks.uploadReceipt }));
vi.mock("@/lib/item-photos", () => ({ uploadItemPhotos: mocks.uploadPhotos }));
vi.mock("sonner", () => ({ toast: mocks.toast }));

import { Route } from "@/routes/_authenticated/app";

function openDialog() {
  const Page = Route.options.component as ComponentType;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ajouter un objet" }));
}

function submissionForm() {
  const form = screen.getByRole("button", { name: /Enregistrer l’objet|Réessayer l’envoi des justificatifs/ }).closest("form");
  if (!form) throw new Error("Formulaire d’ajout introuvable");
  return form;
}

describe("verrou de soumission de l’ajout d’objet", () => {
  beforeEach(() => {
    mocks.insert.mockReset();
    mocks.insertSingle.mockReset();
    mocks.uploadReceipt.mockReset();
    mocks.uploadPhotos.mockReset().mockResolvedValue([]);
    mocks.toast.success.mockReset();
    mocks.toast.error.mockReset();
  });
  afterEach(cleanup);

  it("ignore une deuxième soumission synchrone avant le rendu de isPending", async () => {
    let resolveInsert: ((value: { data: { id: string }; error: null }) => void) | undefined;
    mocks.insertSingle.mockReturnValue(new Promise((resolve) => { resolveInsert = resolve; }));
    openDialog();
    fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Lampe" } });
    const form = submissionForm();

    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1));
    expect(mocks.insertSingle).toHaveBeenCalledTimes(1);
    resolveInsert?.({ data: { id: "item-double" }, error: null });
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Objet ajouté"));
  });

  it("libère le verrou après un échec de justificatif et reprend sans recréer l’objet", async () => {
    mocks.insertSingle.mockResolvedValue({ data: { id: "item-retry" }, error: null });
    mocks.uploadReceipt
      .mockRejectedValueOnce(new Error("réseau"))
      .mockResolvedValueOnce("item-retry/facture.pdf");
    openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Simuler un ticket" }));
    const form = submissionForm();

    fireEvent.submit(form);
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(expect.stringContaining("justificatif non joint")));
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.uploadReceipt).toHaveBeenCalledTimes(1);

    fireEvent.submit(form);
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Objet ajouté"));

    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.uploadReceipt).toHaveBeenCalledTimes(2);
    expect(mocks.uploadReceipt.mock.calls[1]?.[0]).toBe("item-retry");
  });

  it("reprend à la deuxième photo sans doublon même sur double validation", async () => {
    mocks.insertSingle.mockResolvedValue({data:{id:"item-photos"}, error:null});
    mocks.uploadReceipt.mockResolvedValueOnce("1.jpg").mockRejectedValueOnce(new Error("réseau")).mockResolvedValue("ok");
    openDialog();
    fireEvent.click(screen.getByRole("button", {name:"Trois photos"}));
    const form = submissionForm();
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1));
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledTimes(1));
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.uploadReceipt.mock.calls.map(([id,file]) => [id,file.name])).toEqual(
      ["1.jpg","2.jpg","2.jpg","3.jpg"].map(name => ["item-photos",name])
    );
  });
});
