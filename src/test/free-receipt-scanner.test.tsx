import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptScanner } from "@/components/ReceiptScanner";
import type { ComponentProps } from "react";

const scan = vi.hoisted(() => ({ ai: vi.fn(), ocr: vi.fn(), availability: vi.fn(), openai: vi.fn(), consent: vi.fn(), changeConsent: vi.fn(), parse: vi.fn(), parseItems: vi.fn(), getSession:vi.fn(), consentCheck:vi.fn(), authEvent:null as ((event:string)=>void)|null }));

vi.mock("@/hooks/useReceiptAiConsent", () => ({
  useReceiptAiConsent: () => ({ granted: scan.consent(), ready: true, saving: false, failed: false, change: scan.changeConsent }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{
  getSession:scan.getSession,
  onAuthStateChange:(callback:(event:string)=>void)=>{scan.authEvent=callback;return {data:{subscription:{unsubscribe:()=>{scan.authEvent=null;}}}};}
}}}));
vi.mock("@/lib/receipt-ai-consent.functions",()=>({getReceiptAiConsent:scan.consentCheck}));
vi.mock("@/lib/receipt-analysis-memory",async(importOriginal)=>{
  const actual=await importOriginal<typeof import("@/lib/receipt-analysis-memory")>();
  const {createHash}=await import("node:crypto");
  return {...actual,fingerprintPreparedReceipt:async(value:string)=>createHash("sha256").update(value).digest("hex")};
});
vi.mock("@/lib/receipt-ai.functions", () => ({ extractReceiptWithAi: scan.ai })
);
vi.mock("@/lib/receipt-openai.functions", () => ({getOpenAiReceiptAvailability:scan.availability,analyzeReceiptWithOpenAi:scan.openai}));
vi.mock("@/lib/scan", () => ({
  readReceiptText: scan.ocr,
  parseReceipt: scan.parse,
  parseReceiptItems: scan.parseItems,
  shortenProductTitle: (value: string) => value,
}));

describe("lecture de justificatifs pour l’offre gratuite", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    scan.availability.mockResolvedValue({enabled:false});
    scan.consent.mockReturnValue(false);
    scan.parse.mockReturnValue({ price: "15.00" });
    scan.parseItems.mockReturnValue([]);
  });

  it("lit une photo localement sans envoyer la photo au service IA", async () => {
    scan.ocr.mockResolvedValue("Total 15,00");
    const result = vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Galerie" })).toBeEnabled());
    const file = new File(["photo"], "ticket.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"), { target: { files: [file] } });
    await waitFor(() => expect(result).toHaveBeenCalledExactlyOnceWith({ price: "15.00" }, file, "Total 15,00"));
    expect(scan.ocr).toHaveBeenCalledExactlyOnceWith(file, expect.any(Function));
    expect(scan.ai).not.toHaveBeenCalled();
    expect(scan.openai).not.toHaveBeenCalled();
  });

  it("joint une facture PDF même quand la lecture intelligente est indisponible", async () => {
    scan.ai.mockRejectedValue(new Error("Service indisponible"));
    const result = vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Galerie" })).toBeEnabled());
    const file = new File(["pdf"], "facture.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"), { target: { files: [file] } });
    await waitFor(() => expect(result).toHaveBeenCalledExactlyOnceWith({}, file, ""));
    expect(scan.ocr).not.toHaveBeenCalled();
  });
  it("analyzes upon import when the account previously gave explicit consent, preserving multiple items", async ()=>{
    scan.consent.mockReturnValue(true);
    scan.availability.mockResolvedValue({enabled:true});
    const result=vi.fn();
    const first={name:"Aspirateur",invoice_number:"00123",purchase_date:"2026-12-01",price:"99.00"};
    const second={name:"Bouilloire",invoice_number:"00123",purchase_date:"2026-12-01",price:"29.00"};
    scan.openai.mockResolvedValue({items:[first,second],error:null});
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    expect(await screen.findByText(/L’analyse à distance est autorisée/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const file=new File(["pdf"],"facture.pdf",{type:"application/pdf"});
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"),{target:{files:[file]}});
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith(first,file,"",[second]));
    expect(scan.openai).toHaveBeenCalledExactlyOnceWith({data:{dataUrl:expect.stringMatching(/^data:application\/pdf;base64,/)}});
    expect(scan.ocr).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
  });
  it("reports an OpenAI failure without silently replacing it with OCR",async()=>{
    scan.consent.mockReturnValue(true);
    scan.availability.mockResolvedValue({enabled:true,reason:"ready"});
    scan.openai.mockResolvedValue({items:[],error:"Permission OpenAI refusée"});
    const result=vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    expect(await screen.findByText(/L’analyse à distance est autorisée/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const file=new File(["pdf"],"facture.pdf",{type:"application/pdf"});
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"),{target:{files:[file]}});
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de lire ce justificatif automatiquement");
    expect(screen.queryByText(/Permission OpenAI/)).not.toBeInTheDocument();
    expect(scan.openai).toHaveBeenCalledTimes(1);
    expect(scan.ocr).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
    expect(result).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Compléter la fiche" }));
    expect(result).toHaveBeenCalledExactlyOnceWith({}, file, "", [], []);
  });
  it("lets a pilot account scan locally before accepting, or after withdrawing consent", async () => {
    scan.availability.mockResolvedValue({ enabled: true });
    scan.ocr.mockResolvedValue("Total 15,00");
    const result = vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result} />);
    const consent = await screen.findByRole("button", { name: "Autoriser l’analyse de mes justificatifs" });
    fireEvent.click(consent);
    expect(scan.changeConsent).toHaveBeenCalledWith(true);
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"), {
      target: { files: [new File(["photo"], "ticket.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(result).toHaveBeenCalledTimes(1));
    expect(scan.openai).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
  });

  it("keeps local scanning available and hides the technical access decision",async()=>{
    scan.availability.mockResolvedValue({enabled:false,reason:"account"});
    render(<ReceiptScanner scanPhotosLocally onResult={vi.fn()}/>);
    expect(await screen.findByText(/lus sur votre appareil/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox",{name:/Analyser avec OpenAI/})).not.toBeInTheDocument();
  });
});

describe("Complementary screenshots",()=>{
  beforeEach(()=>{vi.resetAllMocks();scan.availability.mockResolvedValue({enabled:true,reason:"ready"});scan.consent.mockReturnValue(true);scan.parse.mockReturnValue({price:"15.00"});scan.parseItems.mockReturnValue([]);});
  it("combines images in one paid request and preserves all original attachments",async()=>{
    const result=vi.fn();
    const item={name:"Chaussures de sécurité",purchase_date:"2026-12-01",purchase_order_number:"CMD123"};
    scan.openai.mockResolvedValue({items:[item],error:null});
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    expect(await screen.findByText(/L’analyse à distance est autorisée/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const input=screen.getByLabelText("Choisir une capture dans la galerie");
    expect(input).toHaveAttribute("multiple");
    const a=new File(["header"],"header.png",{type:"image/png"});
    const b=new File(["article"],"article.png",{type:"image/png"});
    fireEvent.change(input,{target:{files:[a,b]}});
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith(item,a,"",[],[b]));
    expect(scan.openai).toHaveBeenCalledExactlyOnceWith({data:{dataUrls:[expect.stringMatching(/^data:image\/png;base64,/),expect.stringMatching(/^data:image\/png;base64,/)]}});
    expect(scan.ocr).not.toHaveBeenCalled();
  });
  it("ignores an analysis finishing after its form was abandoned",async()=>{
    const result=vi.fn();
    let finish:(value:unknown)=>void=()=>{};
    scan.openai.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
    const {unmount}=render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    expect(await screen.findByText(/L’analyse à distance est autorisée/)).toBeVisible();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"ticket.png",{type:"image/png"})]}});
    await waitFor(()=>expect(scan.openai).toHaveBeenCalledTimes(1));
    unmount();
    finish({items:[{name:"Ancien objet"}],error:null});
    await Promise.resolve();
    await Promise.resolve();
    expect(result).not.toHaveBeenCalled();
  });
});


describe("ordinary paid scanner: conservative local-first analysis",()=>{
  const text="Darty\nDate d'achat : 01/12/2026\nFacture FAC-123\nAspirateur 99,00\nTotal TTC 99,00";
  const fields={name:"Aspirateur",purchase_date:"2026-12-01",store:"Darty",price:"99.00",order_number:"FAC-123",category:"Électroménager"};
  beforeEach(()=>{
    vi.resetAllMocks();
    scan.availability.mockResolvedValue({enabled:false});
    scan.consent.mockReturnValue(true);
    scan.ocr.mockResolvedValue(text);
    scan.parse.mockReturnValue(fields);
    scan.parseItems.mockReturnValue([]);
    scan.ai.mockResolvedValue({fields:null,error:null});
    scan.getSession.mockResolvedValue({data:{session:{user:{id:"u1"},access_token:"test-session"}},error:null});
    scan.consentCheck.mockResolvedValue(true);
  });
  async function select(result:ComponentProps<typeof ReceiptScanner>["onResult"],force=false){
    render(<ReceiptScanner scanPhotosLocally={false} onResult={result}/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Galerie"})).toBeEnabled());
    if(force)fireEvent.click(screen.getByRole("checkbox",{name:/Demander une analyse approfondie/}));
    const file=new File(["photo"],"ticket.jpg",{type:"image/jpeg"});
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[file]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(1));
    return file;
  }
  it("avoids a paid request when a single local product and the total corroborate the price",async()=>{
    const result=vi.fn();
    const file=await select(result);
    expect(result).toHaveBeenCalledWith(fields,file,text);
    expect(scan.ai).not.toHaveBeenCalled();
    expect(scan.openai).not.toHaveBeenCalled();
    expect(screen.getByText(/Aucune analyse distante effectuée/)).toBeVisible();
  });
  it("keeps the existing remote fallback when essential details are missing",async()=>{
    scan.parse.mockReturnValue({...fields,purchase_date:undefined});
    await select(vi.fn());
    expect(scan.ai).toHaveBeenCalledTimes(1);
    expect(scan.openai).not.toHaveBeenCalled();
  });
  it("allows explicit deeper analysis despite locally sufficient fields and resets the choice",async()=>{
    await select(vi.fn(),true);
    expect(scan.ai).toHaveBeenCalledTimes(1);
    await waitFor(()=>expect(screen.getByRole("checkbox",{name:/Demander une analyse approfondie/})).not.toBeChecked());
  });
  it("does not use the paid fallback without consent",async()=>{
    scan.consent.mockReturnValue(false);
    scan.parse.mockReturnValue({price:"99.00"});
    await select(vi.fn());
    expect(scan.ai).not.toHaveBeenCalled();
    expect(scan.openai).not.toHaveBeenCalled();
  });
  it("keeps multiple locally recognized items separate without a paid request",async()=>{
    const second={...fields,name:"Bouilloire",price:"29.00",category:"Cuisine"};
    scan.parseItems.mockReturnValue([fields,second]);
    const result=vi.fn();
    const file=await select(result);
    expect(result).toHaveBeenCalledWith(fields,file,text,[second]);
    expect(scan.ai).not.toHaveBeenCalled();
  });
  it("reuses a successful ordinary analysis of identical prepared bytes within the same form",async()=>{
    scan.parse.mockReturnValue({store:"Darty"});
    scan.ai.mockResolvedValue({fields:{...fields},error:null});
    const result=vi.fn();
    await select(result);
    expect(scan.ai).toHaveBeenCalledTimes(1);
    // A rename alone does not affect the prepared media.
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"copie.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(2));
    expect(scan.ai).toHaveBeenCalledTimes(1);
    expect(scan.consentCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Analyse précédente réutilisée/)).toBeVisible();
  });
  it("does not reuse when the prepared bytes differ or an explicit fresh analysis is requested",async()=>{
    scan.parse.mockReturnValue({store:"Darty"});
    scan.ai.mockResolvedValue({fields:{...fields},error:null});
    const result=vi.fn();
    await select(result);
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["other"],"ticket.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(2));
    expect(scan.ai).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("checkbox",{name:/Demander une analyse approfondie/}));
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["other"],"ticket.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(3));
    expect(scan.ai).toHaveBeenCalledTimes(3);
  });
  it("rechecks consent on a memory hit and does not send another paid request if revoked",async()=>{
    scan.parse.mockReturnValue({store:"Darty"});
    scan.ai.mockResolvedValue({fields:{...fields},error:null});
    const result=vi.fn();
    await select(result);
    scan.consentCheck.mockResolvedValue(false);
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"ticket.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(2));
    expect(result.mock.calls[1]?.[0]).toEqual({store:"Darty"});
    expect(scan.ai).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Analyse précédente réutilisée/)).toBeNull();
  });
  it("clears previous remote analysis after a session change",async()=>{
    scan.parse.mockReturnValue({store:"Darty"});
    scan.ai.mockResolvedValue({fields:{...fields},error:null});
    const result=vi.fn();
    await select(result);
    await act(async()=>{scan.authEvent?.("SIGNED_OUT");});
    scan.getSession.mockResolvedValue({data:{session:{user:{id:"u2"},access_token:"new-session"}},error:null});
    await act(async()=>{scan.authEvent?.("SIGNED_IN");});
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"ticket.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(2));
    expect(scan.ai).toHaveBeenCalledTimes(2);
    expect(scan.consentCheck).not.toHaveBeenCalled();
  });
  it("does not cache failed or empty analyses",async()=>{
    scan.parse.mockReturnValue({store:"Darty"});
    scan.ai.mockResolvedValue({fields:null,error:"indisponible"});
    const result=vi.fn();
    await select(result);
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"ticket.jpg",{type:"image/jpeg"})]}});
    await waitFor(()=>expect(result).toHaveBeenCalledTimes(2));
    expect(scan.ai).toHaveBeenCalledTimes(2);
  });

});
