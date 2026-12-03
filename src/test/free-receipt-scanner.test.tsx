import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptScanner } from "@/components/ReceiptScanner";

const scan = vi.hoisted(() => ({ ai: vi.fn(), ocr: vi.fn(), availability: vi.fn(), openai: vi.fn() }));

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
  });

  it("lit une photo localement sans envoyer la photo au service IA", async () => {
    scan.ocr.mockResolvedValue("Total 15,00");
    const result = vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result} />);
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
    const file = new File(["pdf"], "facture.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"), { target: { files: [file] } });
    await waitFor(() => expect(result).toHaveBeenCalledExactlyOnceWith({}, file, ""));
    expect(scan.ocr).not.toHaveBeenCalled();
  });
  it("uses the OpenAI pilot only after explicit consent, preserving multiple items", async ()=>{
    scan.availability.mockResolvedValue({enabled:true});
    const result=vi.fn();
    const first={name:"Aspirateur",invoice_number:"00123",purchase_date:"2026-12-01",price:"99.00"};
    const second={name:"Bouilloire",invoice_number:"00123",purchase_date:"2026-12-01",price:"29.00"};
    scan.openai.mockResolvedValue({items:[first,second],error:null});
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    fireEvent.click(await screen.findByRole("checkbox",{name:/Analyser avec OpenAI/}));
    const file=new File(["pdf"],"facture.pdf",{type:"application/pdf"});
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"),{target:{files:[file]}});
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith(first,file,"",[second]));
    expect(scan.openai).toHaveBeenCalledExactlyOnceWith({data:{dataUrl:expect.stringMatching(/^data:application\/pdf;base64,/),consent:true}});
    expect(scan.ocr).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
  });
  it("reports an OpenAI failure without silently replacing it with OCR",async()=>{
    scan.availability.mockResolvedValue({enabled:true,reason:"ready"});
    scan.openai.mockResolvedValue({items:[],error:"Permission OpenAI refusée"});
    const result=vi.fn();
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    fireEvent.click(await screen.findByRole("checkbox",{name:/Analyser avec OpenAI/}));
    const file=new File(["pdf"],"facture.pdf",{type:"application/pdf"});
    fireEvent.change(screen.getByLabelText("Ajouter une facture PDF"),{target:{files:[file]}});
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission OpenAI refusée");
    expect(scan.openai).toHaveBeenCalledTimes(1);
    expect(scan.ocr).not.toHaveBeenCalled();
    expect(scan.ai).not.toHaveBeenCalled();
    expect(result).not.toHaveBeenCalled();
  });
  it("explains an account restriction instead of hiding why OpenAI is unavailable",async()=>{
    scan.availability.mockResolvedValue({enabled:false,reason:"account"});
    render(<ReceiptScanner scanPhotosLocally onResult={vi.fn()}/>);
    expect(await screen.findByText("OpenAI : compte non autorisé pour cet essai")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox",{name:/Analyser avec OpenAI/})).not.toBeInTheDocument();
  });
});

describe("Complementary screenshots",()=>{
  beforeEach(()=>{vi.resetAllMocks();scan.availability.mockResolvedValue({enabled:true,reason:"ready"});});
  it("combines images in one paid request and preserves all original attachments",async()=>{
    const result=vi.fn();
    const item={name:"Chaussures de sécurité",purchase_date:"2026-12-01",purchase_order_number:"CMD123"};
    scan.openai.mockResolvedValue({items:[item],error:null});
    render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    fireEvent.click(await screen.findByRole("checkbox",{name:/Analyser avec OpenAI/}));
    const input=screen.getByLabelText("Choisir une capture dans la galerie");
    expect(input).toHaveAttribute("multiple");
    const a=new File(["header"],"header.png",{type:"image/png"});
    const b=new File(["article"],"article.png",{type:"image/png"});
    fireEvent.change(input,{target:{files:[a,b]}});
    await waitFor(()=>expect(result).toHaveBeenCalledExactlyOnceWith(item,a,"",[],[b]));
    expect(scan.openai).toHaveBeenCalledExactlyOnceWith({data:{dataUrls:[expect.stringMatching(/^data:image\/png;base64,/),expect.stringMatching(/^data:image\/png;base64,/)],consent:true}});
    expect(scan.ocr).not.toHaveBeenCalled();
  });
  it("ignores an analysis finishing after its form was abandoned",async()=>{
    const result=vi.fn();
    let finish:(value:unknown)=>void=()=>{};
    scan.openai.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
    const {unmount}=render(<ReceiptScanner scanPhotosLocally onResult={result}/>);
    fireEvent.click(await screen.findByRole("checkbox",{name:/Analyser avec OpenAI/}));
    fireEvent.change(screen.getByLabelText("Choisir une capture dans la galerie"),{target:{files:[new File(["photo"],"ticket.png",{type:"image/png"})]}});
    await waitFor(()=>expect(scan.openai).toHaveBeenCalledTimes(1));
    unmount();
    finish({items:[{name:"Ancien objet"}],error:null});
    await Promise.resolve();
    await Promise.resolve();
    expect(result).not.toHaveBeenCalled();
  });
});
