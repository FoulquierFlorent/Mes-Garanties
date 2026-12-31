import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ItemPhotos, PhotoPicker } from "@/components/ItemPhotos";
import { ProductPhotoSuggestion } from "@/components/ProductPhotoSuggestion";
import { uploadItemPhotos } from "@/lib/item-photos";
import { manufacturerPhoto } from "@/lib/web-product-photo";

const mocks = vi.hoisted(() => ({
  catalog: vi.fn(),
  web: vi.fn(),
  availability: vi.fn(),
  relay: vi.fn(),
  upload: vi.fn(),
  list: vi.fn(),
  download: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/product-photo.functions", () => ({
  lookupProductPhoto: mocks.catalog,
  lookupModelPhoto: mocks.catalog,
  lookupWebProductPhoto: mocks.web,
  getWebPhotoAvailability: mocks.availability,
  downloadVerifiedProductPhoto: mocks.relay,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: mocks.upload, list: mocks.list, download: mocks.download }) },
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.catalog.mockResolvedValue(null);
  mocks.availability.mockResolvedValue({ enabled: true });
});
afterEach(() => vi.unstubAllGlobals());

it("suggests the right photo, accepts it despite browser CORS, and displays the persisted file", async () => {
  const match = manufacturerPhoto("Kumho", "SOLUS 4S HA32")!;
  mocks.web.mockResolvedValue({ candidates: [match], enabled: true });
  mocks.relay.mockResolvedValue({ type: "image/jpeg", base64: btoa("x".repeat(150)) });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("CORS")));
  const selected = vi.fn();
  const view = render(
    <ProductPhotoSuggestion
      reference=""
      brand="Kumho"
      model="SOLUS 4S HA32"
      localOnly
      disabled={false}
      onSelect={selected}
    />,
  );
  await waitFor(() => expect(mocks.availability).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Rechercher par marque et modèle" }));
  expect(await screen.findByRole("img", { name: match.caption })).toHaveAttribute(
    "src",
    match.imageUrl,
  );
  fireEvent.click(screen.getByRole("button", { name: "Utiliser cette photo" }));
  await waitFor(() => expect(selected).toHaveBeenCalledOnce());
  expect(mocks.relay).toHaveBeenCalledWith({ data: { url: match.imageUrl } });
  const file = selected.mock.calls[0]![0] as File;
  expect(file.name).toBe("photo-produit.jpg");
  view.unmount();

  const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo-draft");
  const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const draft = render(<PhotoPicker files={[file]} onChange={vi.fn()} />);
  expect(screen.getByRole("img", { name: file.name })).toHaveAttribute("src", "blob:photo-draft");
  draft.unmount();
  createObjectURL.mockRestore();
  revokeObjectURL.mockRestore();

  mocks.upload.mockResolvedValue({ error: null });
  expect(await uploadItemPhotos("item-test", [file])).toEqual([]);
  const [path] = mocks.upload.mock.calls[0]!;
  mocks.list.mockResolvedValue({
    data: [{ id: "saved-photo", name: path.split("/")[1] }],
    error: null,
  });
  const previewURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:private-photo");
  const release = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  mocks.download.mockResolvedValue({ data: file, error: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const saved = render(
    <QueryClientProvider client={client}>
      <ItemPhotos itemId="item-test" />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("img", { name: "Photo de l’objet" })).toHaveAttribute(
    "src",
    "blob:private-photo",
  );
  expect(mocks.download).toHaveBeenCalledWith(
    path,
    {},
    expect.objectContaining({ cache: "no-store" }),
  );
  fireEvent.error(screen.getByRole("img", { name: "Photo de l’objet" }));
  expect(screen.getByText("Photo enregistrée, aperçu indisponible.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(2));
  saved.unmount();
  expect(release).toHaveBeenCalledWith("blob:private-photo");
  previewURL.mockRestore();
  release.mockRestore();
});

it("retains usable candidates when one preview fails, and keeps the absence message for no candidates", async () => {
  const match = manufacturerPhoto("Kumho", "HA32")!;
  mocks.web
    .mockResolvedValueOnce({
      candidates: [{ ...match, thumbnailUrl: "https://example.com/thumb.jpg" }],
      enabled: true,
    })
    .mockResolvedValueOnce({ candidates: [], enabled: true });
  const ui = (model: string) => (
    <ProductPhotoSuggestion
      key={model}
      reference=""
      brand="Kumho"
      model={model}
      localOnly
      disabled={false}
      onSelect={vi.fn()}
      scanDerived
    />
  );
  const view = render(ui("HA32"));
  const preview = await screen.findByRole("img", { name: match.caption });
  fireEvent.error(preview);
  expect(screen.getByRole("img", { name: match.caption })).toHaveAttribute("src", match.imageUrl);
  fireEvent.error(screen.getByRole("img", { name: match.caption }));
  expect(screen.getByText(/Aperçu indisponible/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Utiliser cette photo" })).toBeEnabled();
  view.rerender(ui("HA99"));
  expect(await screen.findByText(/Aucune photo suffisamment précise/)).toBeInTheDocument();
});

it("previews the verified reference without sending an ASIN or saving anything before confirmation",async()=>{
  const selected=vi.fn();
  const fetchImage=vi.fn().mockResolvedValue({ok:true,blob:async()=>new Blob(["x".repeat(150)],{type:"image/jpeg"})});
  vi.stubGlobal("fetch",fetchImage);
  render(<ProductPhotoSuggestion reference="" brand="Braun" model="AIO3565" localOnly={false} disabled={false} scanDerived onSelect={selected}/>);
  expect(await screen.findByRole("img",{name:/AIO3565/})).toHaveAttribute("src",expect.stringContaining("Braun_AIO3565"));
  expect(mocks.catalog).not.toHaveBeenCalled();
  expect(selected).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Utiliser cette photo"}));
  await waitFor(()=>expect(selected).toHaveBeenCalledOnce());
  expect(selected.mock.calls[0]?.[1]).toContain("Braun — https://fr.braun.com/");
});

it("looks up the barcode automatically, leaving manual addition available on failure",async()=>{
  mocks.catalog.mockRejectedValue(new Error("offline"));
  render(<ProductPhotoSuggestion reference="4006381333931" brand="" model="" localOnly={false} disabled={false} scanDerived onSelect={vi.fn()}/>);
  expect(await screen.findByText(/Aucune photo de catalogue/)).toBeInTheDocument();
  expect(mocks.catalog).toHaveBeenCalledWith({data:{barcode:"4006381333931"}});
  expect(screen.getByRole("button",{name:"Rechercher par code-barres"})).toBeEnabled();
});
