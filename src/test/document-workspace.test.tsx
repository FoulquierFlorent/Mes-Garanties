import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {DocumentWorkspace,type DocumentWorkspaceGateways} from "@/components/DocumentWorkspace";
import {confirmedIndependentTrash,projectIndependentPage,type IndependentEntry,type IndependentLibraryGateway} from "@/lib/independent-library";
import type {OriginalImportGateway} from "@/components/OriginalImportPanel";
import type {UploadReviewGateway} from "@/lib/upload-review";
import type {TrashGateway} from "@/components/DocumentTrashPanel";
const mocks=vi.hoisted(()=>({save:vi.fn(async()=> "download")}));
vi.mock("@/lib/authenticated-download",()=>({saveOrShareBlob:mocks.save}));
const H="10000000-0000-4000-8000-000000000001";
const original:IndependentEntry={id:"10000000-0000-4000-8000-000000000002",name:"Facture été.pdf",householdId:H,byteSize:3,mediaType:"application/pdf",revision:0,visibleLinks:0,canTrash:true};
const empty={entries:[],nextCursor:null};
function gates(){
  return {
    library:{
      list:vi.fn<IndependentLibraryGateway["list"]>().mockResolvedValue({entries:[original],nextCursor:null}),
      download:vi.fn<IndependentLibraryGateway["download"]>().mockResolvedValue(new Blob(["abc"],{type:"application/pdf"})),
      trash:vi.fn<IndependentLibraryGateway["trash"]>().mockResolvedValue({status:"trashed",id:original.id,revision:1,trashedAt:"2026-12-14T01:00:00Z"})
    },
    importOriginal:{submit:vi.fn<OriginalImportGateway["submit"]>()},
    review:{list:vi.fn<UploadReviewGateway["list"]>().mockResolvedValue({entries:[],complete:true}),preserve:vi.fn<UploadReviewGateway["preserve"]>()},
    trash:{list:vi.fn<TrashGateway["list"]>().mockResolvedValue({entries:[],complete:true}),restore:vi.fn<TrashGateway["restore"]>()}
  };
}
const view=(g:DocumentWorkspaceGateways)=>render(<DocumentWorkspace scopeKey="a" householdId={H} target={null} gateways={g}/>);
const nav=(name:string)=>fireEvent.click(screen.getByRole("navigation",{name:"Navigation des justificatifs"}).querySelectorAll("button")[["Bibliothèque","Importer","Imports en attente","Corbeille"].indexOf(name)]!);
describe("workspace library projection",()=>{
  it("accepts independent originals, strips internal values, rejects wrong scope and cursor",()=>{
    const page=projectIndependentPage({entries:[{...original,storagePath:"PRIVATE",sha256:"PRIVATE"}],nextCursor:null},H,null);
    expect(page.entries).toEqual([original]);
    expect(JSON.stringify(page)).not.toContain("PRIVATE");
    expect(()=>projectIndependentPage({entries:[original],nextCursor:null},null,null)).toThrow();
    expect(()=>projectIndependentPage({entries:[original],nextCursor:original.id},H,original.id)).toThrow();
    expect(()=>projectIndependentPage({entries:[original],nextCursor:"bad"},H,null)).toThrow();
  });
  it("requires the next exact lifecycle revision for document trash",()=>{
    expect(confirmedIndependentTrash({status:"trashed",id:original.id,revision:1,trashedAt:"2026-12-14T01:00:00Z"},original)).toBe(true);
    expect(confirmedIndependentTrash({status:"trashed",id:original.id,revision:0,trashedAt:"2026-12-14T01:00:00Z"},original)).toBe(false);
  });
});
describe("candidate document workspace",()=>{
  afterEach(()=>{cleanup();vi.clearAllMocks();});
  it("opens independent library and loads the other panels only when selected",async()=>{
    const api=gates();view(api);
    await screen.findByText(original.name);
    expect(screen.getByText(/0 association\(s\) visible\(s\)/)).toBeVisible();
    expect(api.review.list).not.toHaveBeenCalled();expect(api.trash.list).not.toHaveBeenCalled();
    nav("Imports en attente");
    await screen.findByText("Aucun import en attente de revue dans cet espace.");
    nav("Corbeille");await screen.findByText("La corbeille est vide.");
    nav("Bibliothèque");await screen.findByText(original.name);
    expect(api.library.list).toHaveBeenCalledTimes(2);
  });
  it("keeps the same interrupted import reservation when moving between tabs",async()=>{
    const api=gates();api.importOriginal.submit.mockResolvedValueOnce({status:"interrupted"}).mockImplementationOnce(async r=>({status:"published",documentId:r.id,outcome:"independent",linkedRevision:null}));
    view(api);await screen.findByText(original.name);nav("Importer");
    fireEvent.change(screen.getByLabelText("Sélectionner un original"),{target:{files:[new File(["%PDF-1.7\nsynthetic"],"test.pdf",{type:"application/pdf"})]}});
    fireEvent.click(screen.getByRole("button",{name:"Confirmer l’import"}));
    await screen.findByRole("button",{name:"Vérifier et reprendre le même import"});
    nav("Bibliothèque");await screen.findByText(original.name);nav("Importer");
    fireEvent.click(screen.getByRole("button",{name:"Vérifier et reprendre le même import"}));
    await screen.findByText(/Publication indépendante confirmée/);
    expect(api.importOriginal.submit.mock.calls[0]?.[0]).toBe(api.importOriginal.submit.mock.calls[1]?.[0]);
    fireEvent.click(screen.getByRole("button",{name:"Importer un autre justificatif"}));
    expect(screen.getByRole("button",{name:"Confirmer l’import"})).toBeDisabled();
  });
  it("filters loaded originals and downloads only a verified-size matching type",async()=>{
    const api=gates();view(api);await screen.findByText(original.name);
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"ete"}});
    expect(screen.getByText(original.name)).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Télécharger "+original.name}));
    await screen.findByText(/Vérifiez que l’original/);
    expect(api.library.download).toHaveBeenCalledWith({id:original.id,revision:0},expect.any(AbortSignal));
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
  it("requires confirmation and clears the active list after successful trash",async()=>{
    const api=gates();view(api);await screen.findByText(original.name);
    fireEvent.click(screen.getByRole("button",{name:"Mettre à la corbeille "+original.name}));
    expect(api.library.trash).not.toHaveBeenCalled();
    api.library.list.mockResolvedValue(empty);
    fireEvent.click(screen.getByRole("button",{name:"Confirmer la mise à la corbeille"}));
    await screen.findByText(/Justificatif mis à la corbeille/);
    expect(api.library.trash).toHaveBeenCalledWith({id:original.id,revision:0,confirmed:true},expect.any(AbortSignal));
    await waitFor(()=>expect(screen.queryByText(original.name)).toBeNull());
    nav("Corbeille");await screen.findByText("La corbeille est vide.");
  });
  it("does not offer trash to a read-only account",async()=>{
    const api=gates();api.library.list.mockResolvedValue({entries:[{...original,canTrash:false}],nextCursor:null});
    view(api);await screen.findByText(original.name);
    expect(screen.queryByRole("button",{name:"Mettre à la corbeille "+original.name})).toBeNull();
    expect(api.library.trash).not.toHaveBeenCalled();
  });
  it("loads the next page, keeps partial-results notice, rejects stale duplicate page",async()=>{
    const api=gates();
    api.library.list.mockResolvedValueOnce({entries:[original],nextCursor:original.id}).mockResolvedValueOnce({entries:[original],nextCursor:null});
    view(api);await screen.findByText(/Résultats partiels/);
    fireEvent.click(screen.getByRole("button",{name:"Charger les originaux suivants"}));
    await screen.findByRole("alert");
    expect(screen.queryByText(original.name)).toBeNull();
  });
  it("clears the old workspace and aborts its read on scope change",async()=>{
    const api=gates();let finish!:(p:{entries:IndependentEntry[];nextCursor:null})=>void;
    api.library.list.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=view(api);const signal=api.library.list.mock.calls[0]![1];
    const next=gates();next.library.list.mockResolvedValue(empty);
    rerender(<DocumentWorkspace scopeKey="b" householdId={null} target={null} gateways={next}/>);
    expect(signal.aborted).toBe(true);
    await screen.findByText(/Aucun original accessible/);
    await act(async()=>finish({entries:[original],nextCursor:null}));
    expect(screen.queryByText(original.name)).toBeNull();
  });
});
