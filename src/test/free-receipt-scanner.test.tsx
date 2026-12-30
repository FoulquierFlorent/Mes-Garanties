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
  it("keeps local mode available without consent or a remote call", async () => {
    scan.availability.mockResolvedValue({ enabled: true });
    render(<ReceiptScanner scanPhotosLocally onResult={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continuer sans IA" }));
    expect(screen.getByText("Lecture sur cet appareil")).toBeVisible();
    expect(screen.getByRole("button", { name: "Ticket" })).toBeEnabled();
    expect(scan.changeConsent).not.toHaveBeenCalled();
    expect(scan.openai).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Options IA"));
    expect(screen.getByText("Autoriser l’IA")).toBeVisible();
  });

  it("collapses consent information only after confirmation and allows withdrawal", async () => {
    scan.availability.mockResolvedValue({ enabled: true });
    const view = <ReceiptScanner scanPhotosLocally onResult={vi.fn()} />;
    const { rerender } = render(view);
    const notice = await screen.findByText(/Préremplissage par OpenAI/);
    expect(notice).toHaveTextContent(/OpenAI via Lovable/);
    fireEvent.click(screen.getByText("En savoir plus"));
    fireEvent.click(screen.getByText("Autoriser l’IA"));
    expect(notice).toBeVisible();
    scan.consent.mockReturnValue(true);
    rerender(<ReceiptScanner scanPhotosLocally onResult={vi.fn()} />);
    expect(notice).not.toBeInTheDocument();
    expect(screen.getByText("Analyse IA activée")).toBeVisible();
    expect(screen.getByText("En savoir plus").closest("details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Retirer l’accord"));
    expect(scan.changeConsent).toHaveBeenLastCalledWith(false);
  });

  it("lets a pilot account scan locally before accepting, or after withdrawing consent", async () => {
    scan.availability.mockResolvedValue({ enabled: true });
    scan.ocr.mockResolvedValue("Total 15,00");
    const result = vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result} />);
    const consent = await screen.findByRole("button", { name: "Autoriser l’IA" });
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
