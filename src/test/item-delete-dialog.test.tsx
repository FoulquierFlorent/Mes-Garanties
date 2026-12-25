import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeleteItem } from "@/components/DeleteItem";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/item-deletion", () => ({ deleteItemWithFiles: send }));

function show() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <DeleteItem id="object" name="Lampe" shared />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Supprimer « Lampe »" }));
  return client;
}

afterEach(() => {
  cleanup();
  send.mockReset();
});

describe("confirmation de suppression", () => {
  it("ouvre un dialogue explicite et annule sans aucun appel", () => {
    show();
    expect(screen.getByRole("alertdialog")).toHaveAccessibleName("Supprimer « Lampe » ?");
    expect(screen.getByText(/tous les membres du foyer/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it("empêche une double confirmation et vide uniquement les fichiers du bon objet", async () => {
    let done!: (value: { deleted: boolean; fileCleanupWarning: boolean }) => void;
    const pending = new Promise((resolve) => {
      done = resolve;
    });
    send.mockReturnValue(pending);
    const client = show();
    client.setQueryData(["receipts", "object"], ["facture"]);
    client.setQueryData(["receipts", "other"], ["autre"]);
    const confirm = screen.getByRole("button", { name: "Supprimer définitivement" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith({ data: { itemId: "object", confirmed: true } });
    done({ deleted: true, fileCleanupWarning: false });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(client.getQueryData(["receipts", "object"])).toBeUndefined();
    expect(client.getQueryData(["receipts", "other"])).toEqual(["autre"]);
  });
});
