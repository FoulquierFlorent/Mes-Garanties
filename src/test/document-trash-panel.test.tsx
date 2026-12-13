import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentTrashPanel, type TrashEntry, type TrashGateway, type TrashPage, type RestoreReceipt } from "@/components/DocumentTrashPanel";

const item: TrashEntry = { id: "same-id", kind: "item", name: "Téléviseur", shared: true, trashedAt: "2026-12-13T10:00:00Z" };
const doc: TrashEntry = { id: "same-id", kind: "document", name: "Facture TV.pdf", shared: false, trashedAt: "2026-12-13T10:00:00Z" };
function gateway(entries: TrashEntry[] = [item, doc]) {
  return {
    list: vi.fn<TrashGateway["list"]>().mockResolvedValue({ entries, complete: true }),
    restore: vi.fn<TrashGateway["restore"]>().mockResolvedValue({ status: "restored", id: doc.id, kind: "document", trashedAt: null }),
  };
}
async function selectDoc() {
  fireEvent.click(await screen.findByRole("button", { name: "Restaurer Facture TV.pdf" }));
}
function confirm() { fireEvent.click(screen.getByRole("button", { name: "Confirmer la restauration" })); }

describe("candidate document trash interface", () => {
  afterEach(cleanup);
  it("distinguishes objects and invoices even when IDs match, and filters without writing", async () => {
    const api = gateway();
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await screen.findByText(item.name);
    expect(screen.getByText(doc.name)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Justificatifs" }));
    expect(screen.queryByText(item.name)).toBeNull();
    expect(screen.getByText(doc.name)).toBeTruthy();
    expect(api.restore).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation and allows cancellation", async () => {
    const api = gateway();
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await selectDoc();
    expect(api.restore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("group", { name: "Confirmation de restauration" })).toBeNull();
    expect(api.restore).not.toHaveBeenCalled();
  });
  it("restores only the chosen document with its expected trash timestamp, refreshes the list", async () => {
    const api = gateway();
    api.list.mockResolvedValueOnce({ entries: [item, doc], complete: true }).mockResolvedValueOnce({ entries: [item], complete: true });
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await selectDoc(); confirm();
    await screen.findByText("Justificatif restauré.");
    await waitFor(() => expect(screen.queryByText(doc.name)).toBeNull());
    expect(screen.getByText(item.name)).toBeTruthy();
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(api.restore).toHaveBeenCalledWith({ id: doc.id, kind: "document", trashedAt: doc.trashedAt }, expect.any(AbortSignal));
  });
  it("sends the exact tracked item revision and checks the next revision in the confirmation", async () => {
    const tracked: TrashEntry = { ...item, revision: 12 };
    const api = gateway([tracked,doc]);
    api.list.mockResolvedValueOnce({entries:[tracked,doc],complete:true}).mockResolvedValueOnce({entries:[doc],complete:true});
    api.restore.mockResolvedValue({status:"restored",id:tracked.id,kind:"item",trashedAt:null,revision:13});
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    fireEvent.click(await screen.findByRole("button",{name:"Restaurer Téléviseur"}));
    confirm();
    await screen.findByText("Objet restauré.");
    expect(api.restore).toHaveBeenCalledWith({id:tracked.id,kind:"item",trashedAt:tracked.trashedAt,revision:12},expect.any(AbortSignal));
    await waitFor(()=>expect(screen.queryByText(tracked.name)).toBeNull());
  });
  it("does not confirm a tracked restoration without the expected next revision", async () => {
    const tracked: TrashEntry = {...item,revision:12};
    const api=gateway([tracked]);
    api.restore.mockResolvedValue({status:"restored",id:tracked.id,kind:"item",trashedAt:null,revision:12});
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    fireEvent.click(await screen.findByRole("button",{name:"Restaurer Téléviseur"}));
    confirm();
    await screen.findByRole("alert");
    expect(screen.queryByText("Objet restauré.")).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(1);
  });
  it("does not claim success when access or state changed", async () => {
    const api = gateway();
    api.restore.mockResolvedValue({ status: "not_available" });
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await selectDoc(); confirm();
    await screen.findByRole("alert");
    expect(screen.queryByText("Justificatif restauré.")).toBeNull();
    expect(screen.queryByText(doc.name)).toBeNull();
    expect(screen.queryByText("La corbeille est vide.")).toBeNull();
  });
  it("does not claim success for a response concerning the wrong kind", async () => {
    const api = gateway();
    api.restore.mockResolvedValue({ status: "restored", id: doc.id, kind: "item", trashedAt: null });
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await selectDoc(); confirm();
    await screen.findByRole("alert");
    expect(screen.queryByText("Justificatif restauré.")).toBeNull();
  });
  it("distinguishes unavailable and incomplete results from an empty verified trash", async () => {
    const api = gateway();
    api.list.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({ entries: [], complete: false }).mockResolvedValueOnce({ entries: [], complete: true });
    render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await screen.findByRole("alert");
    expect(screen.queryByText("La corbeille est vide.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));
    await screen.findByText("Aucun élément trouvé dans les résultats chargés.");
    expect(screen.queryByText("La corbeille est vide.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));
    await screen.findByText("La corbeille est vide.");
  });
  it("cancels the old scope and never displays a late list from another account", async () => {
    let finish!: (page: TrashPage) => void;
    const old = gateway();
    old.list.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const current = gateway([]);
    const { rerender } = render(<DocumentTrashPanel gateway={old} sessionKey="a" />);
    const oldSignal = old.list.mock.calls[0]![0];
    rerender(<DocumentTrashPanel gateway={current} sessionKey="b" />);
    expect(oldSignal.aborted).toBe(true);
    await screen.findByText("La corbeille est vide.");
    await act(async () => finish({ entries: [doc], complete: true }));
    expect(screen.queryByText(doc.name)).toBeNull();
  });
  it("does not duplicate a restore in flight or show a late confirmation after account switch", async () => {
    let finish!: (r: RestoreReceipt) => void;
    const api = gateway();
    api.restore.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const { rerender } = render(<DocumentTrashPanel gateway={api} sessionKey="a" />);
    await selectDoc(); confirm();
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "Restaurer Facture TV.pdf" }) as HTMLButtonElement).disabled).toBe(true);
    const signal = api.restore.mock.calls[0]![1];
    rerender(<DocumentTrashPanel gateway={gateway([])} sessionKey="b" />);
    expect(signal.aborted).toBe(true);
    await act(async () => finish({ status: "restored", id: doc.id, kind: "document", trashedAt: null }));
    expect(screen.queryByText("Justificatif restauré.")).toBeNull();
    expect(screen.queryByText(doc.name)).toBeNull();
  });
});
