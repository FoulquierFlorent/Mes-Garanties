import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommercialWarrantyTermEditor } from "@/components/CommercialWarrantyTermEditor";
describe("candidate commercial duration editor", () => {
  afterEach(cleanup);
  const setup=()=>{ const confirm=vi.fn(); render(<CommercialWarrantyTermEditor initial={null} suggestedStart="2026-01-31" onConfirm={confirm}/>); return confirm; };
  const mode=(value:string)=>fireEvent.change(screen.getByLabelText("Type de durée"),{target:{value}});
  const submit=()=>fireEvent.click(screen.getByRole("button",{name:"Valider la durée"}));
  it("previews and submits three months",()=>{
    const confirm=setup();
    fireEvent.change(screen.getByLabelText("Nombre de mois"),{target:{value:"3"}});
    expect(screen.getByText("Échéance prévue : 30/04/2026")).toBeTruthy();
    submit(); expect(confirm).toHaveBeenCalledWith({mode:"months",startDate:"2026-01-31",months:3});
  });
  it("submits a five-year contract as sixty months",()=>{
    const confirm=setup(); mode("years");
    fireEvent.change(screen.getByLabelText("Nombre d'années"),{target:{value:"5"}});
    submit(); expect(confirm).toHaveBeenCalledWith({mode:"months",startDate:"2026-01-31",months:60});
  });
  it("rejects a contract ending before its start",()=>{
    const confirm=setup(); mode("date");
    fireEvent.change(screen.getByLabelText("Date de fin"),{target:{value:"2026-01-01"}});
    submit(); expect(screen.getByRole("alert")).toBeTruthy(); expect(confirm).not.toHaveBeenCalled();
  });
  it("keeps lifetime and unknown contracts free of fake expiration dates",()=>{
    const confirm=setup(); mode("lifetime"); submit();
    expect(confirm).toHaveBeenLastCalledWith({mode:"lifetime",startDate:"2026-01-31"});
    mode("unknown"); fireEvent.change(screen.getByLabelText("Date de début (facultative)"),{target:{value:""}});
    submit(); expect(confirm).toHaveBeenLastCalledWith({mode:"unknown"});
    expect(screen.queryByText(/Échéance prévue/)).toBeNull();
  });
});
