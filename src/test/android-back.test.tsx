import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { DiscardItemDraft } from "@/components/DiscardItemDraft";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { handleAndroidBack } from "@/lib/android-back";

const exit = vi.fn();
afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function Editor() {
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog open onOpenChange={v => setConfirm(!v)}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Nouvel objet</DialogTitle>
        <input aria-label="Nom" defaultValue="Grille-pain" />
        <DiscardItemDraft open={confirm} saved={false} onCancel={() => setConfirm(false)} onDiscard={vi.fn()} />
      </DialogContent>
    </Dialog>
  );
}

describe("Retour Android", () => {
  it("propose d’abandonner, puis annule le dialogue sans perdre la saisie", async () => {
    window.history.replaceState({}, "", "/app");
    render(<Editor />);
    act(() => handleAndroidBack(true, exit));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    act(() => handleAndroidBack(true, exit));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((screen.getByLabelText("Nom") as HTMLInputElement).value).toBe("Grille-pain");
    expect(exit).not.toHaveBeenCalled();
  });

  it.each(["menu", "listbox", "dialog", "alertdialog"])("respecte une couche %s qui refuse de se fermer", role => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    render(<div data-state="open" role={role} />);
    handleAndroidBack(true, exit);
    expect(exit).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it("revient à la page précédente hors racine et quitte depuis une racine sans fenêtre", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    window.history.replaceState({}, "", "/objet/test");
    handleAndroidBack(true, exit);
    expect(back).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    window.history.replaceState({}, "", "/calendrier");
    handleAndroidBack(true, exit);
    expect(exit).toHaveBeenCalledOnce();
  });
});
