// @vitest-environment node
import {describe,expect,it,vi} from "vitest";
import {planSummarySidecars,collectSummaryInput,readBoundedSummary,SUMMARY_MAX_LISTED_FILES,SUMMARY_MAX_SIDECAR_BYTES,SUMMARY_MAX_OUTPUT_CHARS,SUMMARY_MAX_WIRE_BYTES} from "@/lib/receipt-summary-bounds";
const signal=()=>new AbortController().signal;
const original={name:"facture.pdf",id:"original",metadata:{size:100}};
const ocr={name:"facture.pdf.ocr.txt",id:"ocr",metadata:{size:3}};
const enc=new TextEncoder();
const event=(value:unknown)=>"data: "+JSON.stringify(value)+"\n\n";
const done=event({type:"response.completed",response:{status:"completed"}});
function stream(...parts:string[]){
  return new ReadableStream<Uint8Array>({start(controller){for(const part of parts)controller.enqueue(enc.encode(part));controller.close();}});
}
describe("bounded receipt summary",()=>{
  it("selects only derivatives with originals in the same complete inventory",()=>{
    expect(planSummarySidecars([original,ocr])).toEqual([{name:ocr.name,bytes:3}]);
    expect(()=>planSummarySidecars([ocr])).toThrow("summary_inventory_invalid");
    expect(()=>planSummarySidecars([original,ocr,ocr])).toThrow("summary_inventory_invalid");
    expect(()=>planSummarySidecars([original,{...ocr,name:"../secret.ocr.txt"}])).toThrow("summary_inventory_invalid");
  });
  it("rejects oversized or unknown manifests instead of silently truncating",()=>{
    expect(()=>planSummarySidecars(Array.from({length:SUMMARY_MAX_LISTED_FILES+1},(_,i)=>({...original,name:"f"+i})))).toThrow("summary_inventory_limit");
    expect(()=>planSummarySidecars([original,{...ocr,metadata:{}}])).toThrow("summary_input_limit");
    expect(()=>planSummarySidecars([original,{...ocr,metadata:{size:SUMMARY_MAX_SIDECAR_BYTES+1}}])).toThrow("summary_input_limit");
  });
  it("checks the actual downloaded size and never submits a changed derivative",async()=>{
    const plan=planSummarySidecars([original,ocr]);
    await expect(collectSummaryInput("Objet",plan,async()=>new Blob(["abc"]),signal())).resolves.toBe("Objet\n\n--- Justificatif 1 ---\nabc");
    await expect(collectSummaryInput("Objet",plan,async()=>new Blob(["abcd"]),signal())).rejects.toThrow("summary_document_changed");
    await expect(collectSummaryInput("Objet",plan,async()=>null,signal())).rejects.toThrow("summary_document_changed");
  });
  it("does not include storage filenames or bypass a cumulative byte limit",async()=>{
    const input=await collectSummaryInput("Objet",planSummarySidecars([original,ocr]),async()=>new Blob(["abc"]),signal());
    expect(input).not.toContain("facture.pdf");
    const rows=[{name:"a.pdf.ocr.txt",bytes:12000},{name:"b.pdf.ocr.txt",bytes:12000}];
    await expect(collectSummaryInput("Objet",rows,async()=>new Blob(["é".repeat(6000)]),signal())).rejects.toThrow("summary_input_limit");
  });
  it("stops a cancelled collection before download",async()=>{
    const c=new AbortController();c.abort();
    const download=vi.fn(async()=>new Blob(["abc"]));
    await expect(collectSummaryInput("Objet",planSummarySidecars([original,ocr]),download,c.signal)).rejects.toThrow();
    expect(download).not.toHaveBeenCalled();
  });
  it("accepts only a completed bounded response, including split SSE chunks",async()=>{
    const raw=event({type:"response.output_text.delta",delta:"Résumé valide"})+done;
    await expect(readBoundedSummary(stream(raw.slice(0,9),raw.slice(9)),signal())).resolves.toBe("Résumé valide");
    await expect(readBoundedSummary(stream(event({type:"response.output_text.delta",delta:"Partiel"})),signal())).rejects.toThrow("summary_response_invalid");
    await expect(readBoundedSummary(stream(event({type:"response.incomplete"}),done),signal())).rejects.toThrow("summary_response_invalid");
    await expect(readBoundedSummary(stream(done),signal())).rejects.toThrow("summary_response_invalid");
  });
  it("caps both output and total streamed response bytes",async()=>{
    await expect(readBoundedSummary(stream(event({type:"response.output_text.delta",delta:"x".repeat(SUMMARY_MAX_OUTPUT_CHARS+1)}),done),signal())).rejects.toThrow("summary_output_limit");
    await expect(readBoundedSummary(stream(" ".repeat(SUMMARY_MAX_WIRE_BYTES+1)),signal())).rejects.toThrow("summary_output_limit");
  });
});
