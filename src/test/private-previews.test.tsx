import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ItemWarrantyDetails } from "@/components/ItemWarrantyDetails";
import type { Item } from "@/lib/items";
import { ItemPhotos, ItemThumbnail } from "@/components/ItemPhotos";
import { Receipts } from "@/components/Receipts";
import { clearPrivatePreviews, usePrivatePreview } from "@/hooks/usePrivatePreview";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  download: vi.fn(),
  createSignedUrl: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: mocks.from } } }));

const photo = new Blob(["photo"], { type: "image/jpeg" });
const pdf = new Blob(["%PDF-1.4"], { type: "application/pdf" });
const denied = { data: null, error: new Error("not allowed") };
let counter = 0;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue(mocks);
  mocks.download.mockResolvedValue({ data: photo, error: null });
  mocks.list.mockResolvedValue({ data: [{ id: "file", name: "objet.jpg" }], error: null });
  counter = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:local-" + ++counter);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  expect(mocks.createSignedUrl).not.toHaveBeenCalled();
});

it("checks access on every opening and releases the previous PDF on close", async () => {
  mocks.list.mockResolvedValue({ data: [{ id: "receipt", name: "facture.pdf" }], error: null });
  mocks.download.mockResolvedValueOnce({ data: pdf, error: null }).mockResolvedValueOnce(denied);
  const c = client();
  render(
    <QueryClientProvider client={c}>
      <Receipts itemId="objet" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "facture.pdf" }));
  expect(await screen.findByTitle("facture.pdf")).toHaveAttribute("src", "blob:local-1");
  expect(mocks.from).toHaveBeenCalledWith("receipts");
  expect(mocks.download).toHaveBeenCalledWith(
    "objet/facture.pdf",
    {},
    expect.objectContaining({ cache: "no-store" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1"));
  fireEvent.click(await screen.findByRole("button", { name: "facture.pdf" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Aperçu indisponible");
  expect(mocks.download).toHaveBeenCalledTimes(2);
  expect(screen.queryByTitle("facture.pdf")).toBeNull();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
});

it("does not reuse a gallery preview as authorization to open a full photo", async () => {
  mocks.download.mockResolvedValueOnce({ data: photo, error: null }).mockResolvedValueOnce(denied);
  const c = client();
  render(
    <QueryClientProvider client={c}>
      <ItemPhotos itemId="objet" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Agrandir la photo" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Aperçu indisponible");
  expect(mocks.download).toHaveBeenCalledTimes(2);
  expect(mocks.from).toHaveBeenCalledWith("item-photos");
  expect(c.getQueryData(["item-photos", "objet"])).toEqual([{ name: "objet.jpg" }]);
  expect(document.querySelector("a[href]")).toBeNull();
});

it("keeps only the path in the thumbnail cache and clears the local URL on account change", async () => {
  const c = client();
  render(
    <QueryClientProvider client={c}>
      <ItemThumbnail itemId="objet" category="Autre" />
    </QueryClientProvider>,
  );
  expect(await screen.findByAltText("Photo jointe à l’objet")).toHaveAttribute(
    "src",
    "blob:local-1",
  );
  expect(c.getQueryData(["item-thumbnail", "objet"])).toBe("objet/objet.jpg");
  act(() => {
    window.dispatchEvent(new Event(clearPrivatePreviews));
  });
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1");
  expect(screen.queryByAltText("Photo jointe à l’objet")).toBeNull();
});

it("ignores an unfinished download when the identity changes", async () => {
  let resolve!: (value: { data: Blob; error: null }) => void;
  mocks.download.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { result } = renderHook(() => usePrivatePreview("receipts", "objet/image.jpg"));
  act(() => {
    window.dispatchEvent(new Event(clearPrivatePreviews));
  });
  expect(mocks.download.mock.calls[0]?.[2].signal.aborted).toBe(true);
  await act(async () => {
    resolve({ data: photo, error: null });
  });
  expect(result.current.file).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("discards the previous file when a different item is selected", async () => {
  mocks.download.mockResolvedValueOnce({ data: photo, error: null }).mockResolvedValueOnce(denied);
  const { result, rerender } = renderHook(
    (path: string) => usePrivatePreview("item-photos", path),
    { initialProps: "a/f.jpg" },
  );
  await waitFor(() => expect(result.current.file?.url).toBe("blob:local-1"));
  rerender("b/f.jpg");
  expect(result.current.file).toBeNull();
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1");
});

it("discards a hidden photo and requires new access when the app returns", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  mocks.download.mockResolvedValueOnce({ data: photo, error: null }).mockResolvedValueOnce(denied);
  const { result } = renderHook(() => usePrivatePreview("item-photos", "objet/photo.jpg"));
  await waitFor(() => expect(result.current.file?.url).toBe("blob:local-1"));
  hidden.mockReturnValue(true);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(result.current.file).toBeNull();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1");
  hidden.mockReturnValue(false);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(mocks.download).toHaveBeenCalledTimes(2);
  expect(result.current.file).toBeNull();
});

it.each(["text/html", "image/svg+xml", "application/javascript"])(
  "refuses an unsafe preview type %s",
  async (type) => {
    mocks.download.mockResolvedValueOnce({ data: new Blob(["x"], { type }), error: null });
    const { result } = renderHook(() => usePrivatePreview("receipts", "objet/facture.pdf"));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  },
);

function renderContract(contract_file: string) {
  const item = {
    id: "objet",
    purchase_date: "2026-01-15",
    warranty_months: 24,
    store_warranty_years: 2,
    warranty_details: { store: { contract_file } },
  } as unknown as Item;
  render(
    <QueryClientProvider client={client()}>
      <ItemWarrantyDetails item={item} />
    </QueryClientProvider>,
  );
  return screen.getByRole("button", { name: "Consulter le contrat" });
}

it("vérifie la session à chaque ouverture du contrat sans lien réutilisable", async () => {
  mocks.download.mockResolvedValueOnce({ data: pdf, error: null }).mockResolvedValueOnce(denied);
  const button = renderContract("contrat.pdf");
  fireEvent.click(button);
  expect(await screen.findByTitle("contrat.pdf")).toHaveAttribute("src", "blob:local-1");
  expect(mocks.download).toHaveBeenCalledWith(
    "objet/contrat.pdf",
    {},
    expect.objectContaining({ cache: "no-store" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1");
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("Aperçu indisponible");
  expect(screen.queryByTitle("contrat.pdf")).toBeNull();
});
it.each(["../autre.pdf", "dossier/contrat.pdf", "fichier%2Fcontrat.pdf"])(
  "refuse le chemin de contrat invalide %s",
  (path) => {
    fireEvent.click(renderContract(path));
    expect(mocks.download).not.toHaveBeenCalled();
  },
);
