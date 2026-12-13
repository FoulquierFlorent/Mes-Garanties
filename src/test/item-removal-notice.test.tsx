import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { afterEach,describe,expect,it } from "vitest";
import { ItemRemovalNotice } from "@/components/ItemRemovalNotice";

describe("non-destructive item removal notice",()=>{
  afterEach(cleanup);
  it("explains the temporary suspension and offers only closing the notice",async()=>{
    render(<ItemRemovalNotice name="Téléviseur"/>);
    fireEvent.click(screen.getByRole("button",{name:"Suppression de la fiche"}));
    const dialog=await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Suppression temporairement indisponible");
    expect(dialog).toHaveTextContent("Téléviseur");
    expect(dialog).toHaveTextContent("Aucune suppression ni mise à la corbeille n’a été effectuée.");
    expect(screen.queryByRole("button",{name:/^Supprimer/})).toBeNull();
    expect(screen.queryByRole("button",{name:/Confirmer/})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Fermer"}));
    await waitFor(()=>expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});
