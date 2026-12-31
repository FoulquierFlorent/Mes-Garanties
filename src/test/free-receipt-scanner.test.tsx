import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptScanner } from "@/components/ReceiptScanner";

const scan = vi.hoisted(() => ({ ai: vi.fn(), ocr: vi.fn(), availability: vi.fn(), openai: vi.fn(), consent: vi.fn(), changeConsent: vi.fn() }));

vi.mock("@/hooks/useReceiptAiConsent", () => ({
  useReceiptAiConsent: () => ({ granted: scan.consent(), ready: true, saving: false, failed: false, change: scan.changeConsent }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/receipt-ai.functions", () => ({ extractReceiptWithAi: scan.ai })
);
vi.mock("@/lib/receipt-openai.functions", () => ({getOpenAiReceiptAvailability:scan.availability,analyzeReceiptWithOpenAi:scan.openai}));
vi.mock("@/lib/scan", () => ({
  readReceiptText: scan.ocr,
  parseReceipt: () => ({ price: "15.00" }),
  parseReceiptItems: () => [],
}));

describe("lecture de justificatifs pour l’offre gratuite", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    scan.availability.mockResolvedValue({enabled:false});
    scan.consent.mockReturnValue(false);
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
    expect(await screen.findByText(/Analyse IA activée/)).toBeVisible();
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
    expect(await screen.findByText(/Analyse IA activée/)).toBeVisible();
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
    expect(await screen.findByText(/lus sur votre appareil/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Autoriser|Continuer sans IA|Retirer l’accord/ })).toBeNull();
    expect(scan.changeConsent).not.toHaveBeenCalled();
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
  beforeEach(()=>{vi.resetAllMocks();scan.availability.mockResolvedValue({enabled:true,reason:"ready"});scan.consent.mockReturnValue(true);});
  it("combines images in one paid request and preserves all original attachments",async()=>{
    const result=vi.fn();
    const item={name:"Chaussures de sécurité",purchase_date:"2026-12-01",purchase_order_number:"CMD123"};
    scan.openai.mockResolvedValue({items:[item],error:null});
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    expect(await screen.findByText(/Analyse IA activée/)).toBeVisible();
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
    expect(await screen.findByText(/Analyse IA activée/)).toBeVisible();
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

describe("plusieurs vues locales", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    scan.availability.mockResolvedValue({enabled:false});
    scan.consent.mockReturnValue(false);
  });
  it("collects camera shots, allows removal and attaches every remaining view in order", async () => {
    const result = vi.fn(), pending = vi.fn();
    const images = ["haut", "flou", "milieu", "bas"].map(s => new File([s], s+".jpg", {type:"image/jpeg"}));
    scan.ocr.mockResolvedValueOnce("Magasin\nTicket 445566").mockResolvedValueOnce("Ticket 445566\nBouilloire 15,00").mockResolvedValueOnce("12/10/2025");
    render(<ReceiptScanner scanPhotosLocally onResult={result} onPendingChange={pending}/>);
    await screen.findByText(/lus sur votre appareil/);
    fireEvent.click(screen.getByText(/Ticket long/));
    for (const file of images) fireEvent.change(screen.getByLabelText("Scanner un ticket de caisse"), {target:{files:[file]}});
    fireEvent.click(screen.getByLabelText("Retirer la photo 2"));
    expect(scan.ocr).not.toHaveBeenCalled();
    expect(pending).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByText("Lire le ticket"));
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith({price:"15.00"},images[0],"Magasin\nTicket 445566\nBouilloire 15,00\n12/10/2025",[],images.slice(2)));
    expect(pending).toHaveBeenLastCalledWith(false);
    expect(scan.ai).not.toHaveBeenCalled();
    expect(scan.openai).not.toHaveBeenCalled();
  });
  it("limits the gallery to five and preserves a view when a local read fails", async () => {
    const result=vi.fn();
    const shots=Array.from({length:6},(_,i)=>new File(["img"],i+".jpg",{type:"image/jpeg"}));
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    await screen.findByText(/lus sur votre appareil/);
    const input=screen.getByLabelText("Choisir une capture dans la galerie");
    expect(input).toHaveAttribute("multiple");
    fireEvent.change(input,{target:{files:shots}});
    expect(scan.ocr).not.toHaveBeenCalled();
    scan.ocr.mockRejectedValueOnce(new Error()).mockResolvedValueOnce("Total 15,00");
    fireEvent.change(input,{target:{files:shots.slice(0,2)}});
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith({price:"15.00"},shots[0],"Total 15,00",[],[shots[1]]));
    expect(screen.getByRole("alert")).toHaveTextContent("illisible");
  });
});
