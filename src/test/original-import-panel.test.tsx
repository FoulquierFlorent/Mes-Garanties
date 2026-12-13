import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {OriginalImportPanel,type OriginalImportGateway,type OriginalImportResult} from "@/components/OriginalImportPanel";
const target={id:"target",name:"Téléviseur",revision:4};
const signal=()=>new File(["%PDF-1.7\nsynthetic"],"facture.pdf",{type:"application/pdf"});
const gateway=()=>({submit:vi.fn<OriginalImportGateway["submit"]>()});
const renderPanel=(g:OriginalImportGateway,scopeKey="a")=>render(<OriginalImportPanel scopeKey={scopeKey} householdId="foyer" target={target} gateway={g}/>);
const choose=(file=signal())=>fireEvent.change(screen.getByLabelText("Sélectionner un original"),{target:{files:[file]}});
const confirm=()=>fireEvent.click(screen.getByRole("button",{name:"Confirmer l’import"}));
describe("candidate original import UI",()=>{
  afterEach(cleanup);
  it("does not submit until explicit confirmation and keeps fallback off by default",async()=>{
    const api=gateway();
    api.submit.mockImplementation(async r=>({status:"published",documentId:r.id,outcome:"linked",linkedRevision:5}));
    renderPanel(api);choose();
    expect(api.submit).not.toHaveBeenCalled();
    confirm();
    await screen.findByText(/Publication et association confirmées/);
    const [request]=api.submit.mock.calls[0]!;
    expect(request).toMatchObject({householdId:"foyer",itemId:"target",revision:4,allowIndependent:false,confirmed:true});
    expect(request.file.name).toBe("facture.pdf");
  });
  it("reuses exactly the same reservation, file and authorization after interruption",async()=>{
    const api=gateway();
    api.submit.mockResolvedValueOnce({status:"interrupted"}).mockImplementationOnce(async r=>({status:"published",documentId:r.id,outcome:"independent",linkedRevision:null}));
    renderPanel(api);choose();
    fireEvent.click(screen.getByRole("checkbox"));
    confirm();
    const retry=await screen.findByRole("button",{name:"Vérifier et reprendre le même import"});
    expect(screen.getByLabelText("Sélectionner un original")).toBeDisabled();
    expect(screen.getByRole("checkbox")).toBeDisabled();
    fireEvent.click(retry);
    await screen.findByText(/Publication indépendante confirmée/);
    expect(api.submit.mock.calls[0]?.[0]).toBe(api.submit.mock.calls[1]?.[0]);
    expect(api.submit.mock.calls[0]?.[0].allowIndependent).toBe(true);
  });
  it("does not claim publication when a stale target requires review",async()=>{
    const api=gateway();
    api.submit.mockImplementation(async r=>({status:"needs_review",documentId:r.id}));
    renderPanel(api);choose();confirm();
    await screen.findByText(/reste en attente de revue/);
    expect(screen.queryByText(/Publication et association confirmées/)).toBeNull();
    expect(screen.queryByRole("button",{name:/reprendre le même import/})).toBeNull();
    expect(api.submit).toHaveBeenCalledTimes(1);
  });
  it("refuses an independent publication receipt that was never authorized",async()=>{
    const api=gateway();
    api.submit.mockImplementation(async r=>({status:"published",documentId:r.id,outcome:"independent",linkedRevision:null}));
    renderPanel(api);choose();confirm();
    await screen.findByText(/Résultat non confirmé/);
    expect(screen.queryByText(/Publication indépendante confirmée/)).toBeNull();
  });
  it("rejects unsupported names without submitting",()=>{
    const api=gateway();renderPanel(api);
    choose(new File(["x"],"photo.svg",{type:"image/svg+xml"}));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Confirmer l’import"})).toBeDisabled();
    expect(api.submit).not.toHaveBeenCalled();
  });
  it("allows selecting an HEIC original without promising a preview",async()=>{
    const api=gateway();
    api.submit.mockImplementation(async r=>({status:"published",documentId:r.id,outcome:"linked",linkedRevision:5}));
    renderPanel(api);
    choose(new File(["header fixture"],"photo.HEIC",{type:"image/heic"}));
    expect(screen.getByText(/aperçu ou la lecture OCR HEIC/)).toBeVisible();
    confirm();
    await screen.findByText(/Publication et association confirmées/);
    expect(api.submit.mock.calls[0]?.[0].file.name).toBe("photo.HEIC");
  });
  it("ignores an old publication and discards local reservation when scope changes",async()=>{
    const api=gateway();
    let finish!:(v:OriginalImportResult)=>void;
    api.submit.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=renderPanel(api);choose();confirm();
    await waitFor(()=>expect(api.submit).toHaveBeenCalledTimes(1));
    const [old,oldSignal]=api.submit.mock.calls[0]!;
    rerender(<OriginalImportPanel scopeKey="b" householdId="other" target={target} gateway={gateway()}/>);
    expect(oldSignal.aborted).toBe(true);
    await act(async()=>finish({status:"published",documentId:old.id,outcome:"linked",linkedRevision:5}));
    expect(screen.queryByText(/Publication et association confirmées/)).toBeNull();
    expect(screen.getByRole("button",{name:"Confirmer l’import"})).toBeDisabled();
  });
});
