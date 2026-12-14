import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {UploadReviewPanel} from "@/components/UploadReviewPanel";
import {confirmedUploadReview,projectUploadReviews,type UploadReviewEntry,type UploadReviewGateway,type UploadReviewPage,type UploadReviewReceipt} from "@/lib/upload-review";
const householdId="10000000-0000-4000-8000-000000000001";
const entry:UploadReviewEntry={id:"10000000-0000-4000-8000-000000000002",name:"Facture TV.pdf",mediaType:"application/pdf",byteSize:1000,householdId,reviewAt:"2026-12-14T01:30:00.123456+00:00"};
const page:UploadReviewPage={entries:[entry],complete:true};
const receipt:UploadReviewReceipt={status:"published",documentId:entry.id,reviewAt:entry.reviewAt};
const gateway=()=>({
  list:vi.fn<UploadReviewGateway["list"]>().mockResolvedValue(page),
  preserve:vi.fn<UploadReviewGateway["preserve"]>().mockResolvedValue(receipt)
});
const renderPanel=(api:UploadReviewGateway)=>render(<UploadReviewPanel scopeKey="a" householdId={householdId} gateway={api}/>);
async function select(){fireEvent.click(await screen.findByRole("button",{name:"Conserver Facture TV.pdf"}));}
const confirm=()=>fireEvent.click(screen.getByRole("button",{name:"Confirmer la conservation"}));
describe("pending upload review projection",()=>{
  it("preserves exact timestamp and strips non-display fields",()=>{
    const result=projectUploadReviews({complete:true,entries:[{...entry,token:"PRIVATE",sha256:"PRIVATE",storagePath:"PRIVATE"}]},householdId);
    expect(result).toEqual(page);
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  });
  it("rejects foreign, duplicated, malformed and oversized rows",()=>{
    for(const entries of [[{...entry,householdId:null}],[entry,entry],[{...entry,reviewAt:"bad"}],[{...entry,byteSize:0}],[{...entry,name:"../a.pdf"}],[{...entry,mediaType:"text/html"}]]){
      expect(()=>projectUploadReviews({entries,complete:true},householdId)).toThrow();
    }
  });
  it("requires the exact receipt ID and unrounded timestamp",()=>{
    expect(confirmedUploadReview(receipt,entry)).toBe(true);
    expect(confirmedUploadReview({...receipt,reviewAt:"2026-12-14T01:30:00.123Z"},entry)).toBe(false);
    expect(confirmedUploadReview({status:"denied"},entry)).toBe(false);
  });
});
describe("candidate pending import review panel",()=>{
  afterEach(cleanup);
  it("shows original scope and requires a separate explicit confirmation",async()=>{
    const api=gateway();
    renderPanel(api);
    await select();
    expect(screen.getByText("Espace du foyer")).toBeVisible();
    expect(api.preserve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Annuler"}));
    expect(api.preserve).not.toHaveBeenCalled();
    await select();
    api.list.mockResolvedValue({entries:[],complete:true});
    confirm();
    await screen.findByText(/Conservation indépendante confirmée/);
    await screen.findByText("Aucun import en attente de revue dans cet espace.");
    expect(api.preserve).toHaveBeenCalledExactlyOnceWith({id:entry.id,reviewAt:entry.reviewAt,confirmed:true},expect.any(AbortSignal));
    expect(screen.queryByRole("button",{name:/Supprimer|Associer/})).toBeNull();
  });
  it("does not display successful preservation for an invalid receipt",async()=>{
    const api=gateway();api.preserve.mockResolvedValue({status:"published",documentId:"other",reviewAt:entry.reviewAt});
    renderPanel(api);await select();confirm();
    await screen.findByRole("alert");
    expect(screen.queryByText(/Conservation indépendante confirmée/)).toBeNull();
    expect(screen.queryByText(entry.name)).toBeNull();
    expect(screen.queryByText("Aucun import en attente de revue dans cet espace.")).toBeNull();
  });
  it("distinguishes partial listing, access failure and verified empty results",async()=>{
    const api=gateway();api.list.mockResolvedValueOnce({entries:[],complete:false}).mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({entries:[],complete:true});
    renderPanel(api);
    await screen.findByText("Aucun import trouvé dans les résultats chargés.");
    expect(screen.queryByText("Aucun import en attente de revue dans cet espace.")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Actualiser les imports"}));
    await screen.findByText(/Impossible de vérifier les imports/);
    expect(screen.queryByText("Aucun import en attente de revue dans cet espace.")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Actualiser les imports"}));
    await screen.findByText("Aucun import en attente de revue dans cet espace.");
  });
  it("ignores an old list after the scope changes",async()=>{
    let finish!:(v:UploadReviewPage)=>void;
    const api=gateway();api.list.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=renderPanel(api);
    const oldSignal=api.list.mock.calls[0]![0];
    const next=gateway();next.list.mockResolvedValue({entries:[],complete:true});
    rerender(<UploadReviewPanel scopeKey="b" householdId={null} gateway={next}/>);
    expect(oldSignal.aborted).toBe(true);
    await screen.findByText("Espace personnel");
    await act(async()=>finish(page));
    expect(screen.queryByText(entry.name)).toBeNull();
  });
  it("ignores late mutation receipt after session change and blocks duplicate clicks",async()=>{
    let finish!:(v:UploadReviewReceipt)=>void;
    const api=gateway();api.preserve.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=renderPanel(api);
    await select();confirm();
    await waitFor(()=>expect(api.preserve).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button",{name:"Confirmer la conservation"})).toBeNull();
    const oldSignal=api.preserve.mock.calls[0]![1];
    const next=gateway();next.list.mockResolvedValue({entries:[],complete:true});
    rerender(<UploadReviewPanel scopeKey="b" householdId={null} gateway={next}/>);
    expect(oldSignal.aborted).toBe(true);
    await act(async()=>finish(receipt));
    expect(screen.queryByText(/Conservation indépendante confirmée/)).toBeNull();
  });
  it("reports confirmed preservation separately from a failed refresh",async()=>{
    const api=gateway();api.list.mockResolvedValueOnce(page).mockRejectedValueOnce(Error("offline"));
    renderPanel(api);await select();confirm();
    await screen.findByText(/Conservation confirmée, mais la liste/);
    expect(screen.getByText(/Conservation indépendante confirmée/)).toBeVisible();
    expect(screen.queryByText(entry.name)).toBeNull();
  });
});
