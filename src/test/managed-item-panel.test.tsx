import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {ManagedItemPanel} from "@/components/ManagedItemPanel";
import {projectManagedSnapshot,saveManagedCommercial,type ManagedItemSnapshot,type ManagedItemGateway} from "@/lib/managed-item";
import {buildCommercialPatch} from "@/lib/commercial-warranty-save";
const H="10000000-0000-4000-8000-000000000001",ID="10000000-0000-4000-8000-000000000002",U="10000000-0000-4000-8000-000000000003";
const initial:ManagedItemSnapshot={id:ID,ownerId:U,householdId:H,name:"Téléviseur fictif",revision:4,canManage:true,
  possession:"unspecified",possessionDate:null,purchase_date:"2026-01-31",warranty_months:24,
  store_warranty_years:2,brand_warranty_years:null,constructor_warranty_years:null,extension_warranty_years:null,repair_warranty_years:null,
  warranty_details:{store:{contract_file:"contrat.pdf",historic:"keep"}}};
const term={mode:"months",startDate:"2026-01-31",months:3} as const;
function gates(){
  return {
    load:vi.fn<ManagedItemGateway["load"]>().mockResolvedValue(initial),
    saveTerms:vi.fn<ManagedItemGateway["saveTerms"]>().mockImplementation(async r=>({...initial,...buildCommercialPatch(initial.warranty_details,r.changes),revision:5})),
    savePossession:vi.fn<ManagedItemGateway["savePossession"]>().mockImplementation(async r=>({...initial,possession:r.possession,possessionDate:r.date,revision:5})),
    trash:vi.fn<ManagedItemGateway["trash"]>().mockResolvedValue({status:"trashed",id:ID,revision:5,trashedAt:"2026-12-14T01:00:00Z"}),
    history:{list:vi.fn<ManagedItemGateway["history"]["list"]>().mockResolvedValue({rows:[],complete:true})},
    trashGateway:{list:vi.fn<ManagedItemGateway["trashGateway"]["list"]>().mockResolvedValue({entries:[],complete:true}),
      restore:vi.fn<ManagedItemGateway["trashGateway"]["restore"]>()}
  };
}
const view=(g:ManagedItemGateway)=>render(<ManagedItemPanel itemId={ID} householdId={H} scopeKey="a" gateway={g}/>);
const signal=()=>new AbortController().signal;
describe("managed item contract",()=>{
  it("rejects foreign and malformed snapshots, projects only authorized form fields",()=>{
    expect(projectManagedSnapshot({...initial,privateField:"HIDDEN"},ID,H)).toEqual(initial);
    expect(()=>projectManagedSnapshot({...initial,householdId:null},ID,H)).toThrow();
    expect(()=>projectManagedSnapshot({...initial,revision:NaN},ID,H)).toThrow();
    expect(()=>projectManagedSnapshot({...initial,possession:"unknown"},ID,H)).toThrow();
  });
  it("transmits only requested commercial terms and verifies exact next revision",async()=>{
    const api=gates();
    const result=await saveManagedCommercial(api,initial,{store:term},signal());
    expect(result.status).toBe("saved");
    expect(api.saveTerms).toHaveBeenCalledWith({id:ID,revision:4,changes:{store:term},confirmed:true},expect.any(AbortSignal));
    api.saveTerms.mockResolvedValue({...initial,...buildCommercialPatch(initial.warranty_details,{store:term}),revision:6});
    expect((await saveManagedCommercial(api,initial,{store:term},signal())).status).toBe("unconfirmed");
  });
});
describe("existing managed item interfaces",()=>{
  afterEach(cleanup);
  it("mounts the existing commercial form and asks for explicit final confirmation",async()=>{
    const api=gates();view(api);
    fireEvent.click(await screen.findByRole("button",{name:"Configurer Garantie magasin"}));
    fireEvent.change(screen.getByLabelText("Nombre de mois"),{target:{value:"3"}});
    fireEvent.click(screen.getByRole("button",{name:"Valider la durée"}));
    fireEvent.click(screen.getByRole("button",{name:"Vérifier les modifications"}));
    expect(api.saveTerms).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Confirmer les garanties"}));
    await screen.findByText("Garanties enregistrées.");
    expect(api.saveTerms).toHaveBeenCalledExactlyOnceWith({id:ID,revision:4,changes:{store:term},confirmed:true},expect.any(AbortSignal));
  });
  it("confirms a declared possession without changing warranty fields",async()=>{
    const api=gates();view(api);await screen.findByText(initial.name);
    fireEvent.change(screen.getByLabelText("Situation du bien"),{target:{value:"sold"}});
    fireEvent.click(screen.getByRole("button",{name:"Vérifier la situation"}));
    expect(api.savePossession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Confirmer la situation"}));
    await screen.findByText("Situation du bien enregistrée.");
    expect(api.savePossession).toHaveBeenCalledExactlyOnceWith({id:ID,revision:4,possession:"sold",date:null,confirmed:true},expect.any(AbortSignal));
  });
  it("does not automatically retry a conflict or an unconfirmed save",async()=>{
    const api=gates();api.savePossession.mockResolvedValue(null);
    view(api);await screen.findByText(initial.name);
    fireEvent.change(screen.getByLabelText("Situation du bien"),{target:{value:"donated"}});
    fireEvent.click(screen.getByRole("button",{name:"Vérifier la situation"}));
    fireEvent.click(screen.getByRole("button",{name:"Confirmer la situation"}));
    await screen.findByRole("alert");
    expect(api.savePossession).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(initial.name)).toBeNull();
    expect(screen.queryByText("Situation du bien enregistrée.")).toBeNull();
    expect(api.load).toHaveBeenCalledTimes(1);
  });
  it("opens the existing reversible trash after an exact receipt",async()=>{
    const api=gates();view(api);await screen.findByText(initial.name);
    fireEvent.click(screen.getByRole("button",{name:"Mettre l’objet à la corbeille"}));
    expect(api.trash).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Confirmer la mise à la corbeille"}));
    await screen.findByText("Objet mis à la corbeille. Les justificatifs sont conservés.");
    expect(api.trash).toHaveBeenCalledExactlyOnceWith({id:ID,revision:4,confirmed:true},expect.any(AbortSignal));
    await waitFor(()=>expect(api.trashGateway.list).toHaveBeenCalledTimes(1));
  });
  it("provides history but no write forms to a read-only member",async()=>{
    const api=gates();api.load.mockResolvedValue({...initial,canManage:false});view(api);
    await screen.findByText(/Consultation uniquement/);
    expect(screen.queryByRole("button",{name:"Configurer Garantie magasin"})).toBeNull();
    expect(screen.queryByRole("button",{name:"Mettre l’objet à la corbeille"})).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Historique"}));
    await screen.findByText("Aucune modification enregistrée dans cet historique.");
  });
  it("cancels stale work when the selected account or scope changes",async()=>{
    let finish!:(v:ManagedItemSnapshot|null)=>void;
    const api=gates();api.savePossession.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=view(api);await screen.findByText(initial.name);
    fireEvent.change(screen.getByLabelText("Situation du bien"),{target:{value:"sold"}});
    fireEvent.click(screen.getByRole("button",{name:"Vérifier la situation"}));
    fireEvent.click(screen.getByRole("button",{name:"Confirmer la situation"}));
    const s=api.savePossession.mock.calls[0]![1];
    const next=gates();next.load.mockResolvedValue(null);
    rerender(<ManagedItemPanel itemId={ID} householdId={null} scopeKey="b" gateway={next}/>);
    expect(s.aborted).toBe(true);
    await screen.findByText(/Fiche active protégée indisponible/);
    await act(async()=>finish({...initial,possession:"sold",revision:5}));
    expect(screen.queryByText("Situation du bien enregistrée.")).toBeNull();
  });
});
