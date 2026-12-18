import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteItem } from "@/components/DeleteItem";

const { submit, notify } = vi.hoisted(() => ({
  submit: vi.fn(),
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/lib/item-deletion", () => ({ deleteItemWithFiles: submit }));
vi.mock("sonner", () => ({ toast: notify }));

function openDialog() {
  const qc = new QueryClient();
  qc.setQueryData(["receipts", "test"], ["facture.pdf"]);
  render(
    <QueryClientProvider client={qc}>
      <DeleteItem itemId="test" name="Mon vélo" shared />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Supprimer « Mon vélo »/ }));
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/tous les membres du foyer/)).toBeVisible();
  expect(submit).not.toHaveBeenCalled();
  return { qc, dialog, confirm: dialog.getByRole("button", { name: "Supprimer définitivement" }) };
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Confirmation de la suppression d’objet", () => {
  it("annuler ne déclenche aucune suppression", () => {
    const { dialog } = openDialog();
    fireEvent.click(dialog.getByRole("button", { name: "Annuler" }));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("une réponse négative conserve les pièces et signale l’erreur", async () => {
    submit.mockResolvedValueOnce({ deleted: false });
    const { qc, confirm } = openDialog();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(notify.error).toHaveBeenCalledWith(
        expect.stringContaining("Suppression non confirmée"),
      ),
    );
    expect(qc.getQueryData(["receipts", "test"])).toEqual(["facture.pdf"]);
    expect(notify.success).not.toHaveBeenCalled();
  });
  it("un double clic n’envoie qu’une confirmation et le cache est purgé après succès", async () => {
    submit.mockResolvedValueOnce({ deleted: true, fileCleanupWarning: false });
    const { qc, confirm } = openDialog();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(submit).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledWith({ data: { itemId: "test", confirmed: true } });
    await waitFor(() => expect(notify.success).toHaveBeenCalledOnce());
    expect(qc.getQueryData(["receipts", "test"])).toBeUndefined();
  });
  it("un nettoyage partiel déclenche un avertissement", async () => {
    submit.mockResolvedValueOnce({ deleted: true, fileCleanupWarning: true });
    fireEvent.click(openDialog().confirm);
    await waitFor(() => expect(notify.warning).toHaveBeenCalledOnce());
    expect(notify.success).not.toHaveBeenCalled();
  });
});
