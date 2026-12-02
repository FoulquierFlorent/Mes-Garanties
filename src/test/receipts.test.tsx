import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(async (_path: string, _file: Blob) => ({ error: null })),
  download: vi.fn(async (_path: string) => ({ data: null })),
  recognize: vi.fn(async (_photo: Blob) => ({ data: { text: "Magasin Exemple\nTotal 42,50 EUR" } })),
  terminate: vi.fn(async () => {}),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }), useQuery: () => ({ data: [] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => mocks } } }));
vi.mock("tesseract.js", () => ({ createWorker: async () => ({ recognize: mocks.recognize, terminate: mocks.terminate }) }));
import { Receipts } from "@/components/Receipts";

describe("lecture et classement du ticket", () => {
  afterEach(cleanup);
  it("conserve la photo et le texte lu dans le dossier du même objet", async () => {
    const { container } = render(<Receipts itemId="objet-partage" />);
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("Missing upload input");
    const photo = new File(["photo"], "ticket.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [photo] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(2));
    const photoPath = mocks.upload.mock.calls[0]?.[0];
    const textPath = mocks.upload.mock.calls[1]?.[0];
    expect(photoPath).toMatch(/^objet-partage\/\d+-ticket\.jpg$/);
    expect(textPath).toBe(`${photoPath}.ocr.txt`);
    expect(mocks.recognize).toHaveBeenCalledWith(photo);
    await waitFor(() => expect(mocks.terminate).toHaveBeenCalled());
  });

  it("affiche la rubrique Mes justificatifs avec Photo, Galerie et PDF", async () => {
    mocks.upload.mockClear();
    mocks.recognize.mockClear();
    render(<Receipts itemId="objet-partage" />);
    expect(screen.getByRole("heading", { name: "Mes justificatifs" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Photo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Galerie" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PDF" })).toBeTruthy();
    const pdf = new File(["%PDF-1.4"], "facture.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"), { target: { files: [pdf] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    expect(mocks.upload.mock.calls[0]?.[0]).toMatch(/^objet-partage\/\d+-facture\.pdf$/);
    expect(mocks.recognize).not.toHaveBeenCalled();
  });
});