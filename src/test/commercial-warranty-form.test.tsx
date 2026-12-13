import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommercialWarrantyForm } from "@/components/CommercialWarrantyForm";
describe("commercial warranty form candidate",()=>{
  afterEach(cleanup);
  const item={purchase_date:"2026-01-01",warranty_months:24,warranty_details:{base:{start_date:"2026-01-01"}}};
  it("collects changes and requires final confirmation",()=>{
    const submit=vi.fn();render(<CommercialWarrantyForm item={item} onConfirm={submit}/>);
    fireEvent.click(screen.getByRole("button",{name:"Configurer Garantie magasin"}));
    fireEvent.change(screen.getByLabelText("Nombre de mois"),{target:{value:"6"}});
    fireEvent.click(screen.getByRole("button",{name:"Valider la durée"}));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Vérifier les modifications"}));
    fireEvent.click(screen.getByRole("button",{name:"Confirmer les garanties"}));
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({store_warranty_years:null,warranty_details:expect.objectContaining({base:item.warranty_details.base})}),{store:{mode:"months",startDate:"2026-01-01",months:6}});
  });
  it("does not mistake the inherited constructor property for a configured warranty",()=>{
    const submit=vi.fn();render(<CommercialWarrantyForm item={item} onConfirm={submit}/>);
    expect(screen.queryByRole("button",{name:"Annuler Garantie constructeur"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Configurer Garantie constructeur"}));
    fireEvent.change(screen.getByLabelText("Nombre de mois"),{target:{value:"6"}});
    fireEvent.click(screen.getByRole("button",{name:"Valider la durée"}));
    fireEvent.click(screen.getByRole("button",{name:"Vérifier les modifications"}));
    fireEvent.click(screen.getByRole("button",{name:"Confirmer les garanties"}));
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({constructor_warranty_years:null}),{constructor:{mode:"months",startDate:"2026-01-01",months:6}});
  });
  it("allows cancellation without transmitting a modification",()=>{
    const submit=vi.fn();render(<CommercialWarrantyForm item={item} onConfirm={submit}/>);
    fireEvent.click(screen.getByRole("button",{name:"Configurer Garantie magasin"}));
    fireEvent.change(screen.getByLabelText("Nombre de mois"),{target:{value:"6"}});
    fireEvent.click(screen.getByRole("button",{name:"Valider la durée"}));
    fireEvent.click(screen.getByRole("button",{name:"Annuler Garantie magasin"}));
    expect(screen.queryByRole("button",{name:"Vérifier les modifications"})).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });
});
