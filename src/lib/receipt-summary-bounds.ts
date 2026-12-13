/**
 * Bounds for one receipt summary request. Technical safety limits only,
 * unrelated to the future approved per-plan budget.
 */
export const SUMMARY_MAX_LISTED_FILES=100;
export const SUMMARY_MAX_SIDECARS=8;
export const SUMMARY_MAX_SIDECAR_BYTES=12_000;
export const SUMMARY_MAX_INPUT_BYTES=24_000;
export const SUMMARY_MAX_OUTPUT_CHARS=8_000;
export const SUMMARY_MAX_WIRE_BYTES=96_000;
export const SUMMARY_MAX_OUTPUT_TOKENS=1024;
type ListedFile={name:string;id:string|null;metadata?:unknown};
type Sidecar={name:string;bytes:number};
const encoder=new TextEncoder();
const safeName=(name:string)=>!!name&&name!=="."&&name!==".."&&name.length<=255&&!/[\\/\u0000-\u001f\u007f]/.test(name);
const byteLength=(value:string)=>encoder.encode(value).byteLength;
function recordedSize(metadata:unknown):number|null{
  if(!metadata||typeof metadata!=="object")return null;
  const raw=(metadata as Record<string,unknown>)["size"];
  const size=typeof raw==="number"?raw:typeof raw==="string"&&/^\d+$/.test(raw)?Number(raw):NaN;
  return Number.isSafeInteger(size)&&size>0?size:null;
}
/** Require a complete bounded inventory, safe names, and a matching original
 * in this authorized folder. Unknown/orphaned derivatives are not submitted. */
export function planSummarySidecars(files:readonly ListedFile[]):Sidecar[]{
  if(files.length>SUMMARY_MAX_LISTED_FILES)throw Error("summary_inventory_limit");
  const names=new Set<string>();
  const entries:ListedFile[]=[];
  for(const file of files){
    if(file.name===".emptyFolderPlaceholder")continue;
    if(!safeName(file.name)||!file.id||names.has(file.name))throw Error("summary_inventory_invalid");
    names.add(file.name);entries.push(file);
  }
  const sidecars=entries.filter(file=>file.name.endsWith(".ocr.txt"));
  if(sidecars.length>SUMMARY_MAX_SIDECARS)throw Error("summary_input_limit");
  let total=0;
  return sidecars.sort((a,b)=>a.name.localeCompare(b.name)).map(file=>{
    const original=file.name.slice(0,-".ocr.txt".length);
    if(!safeName(original)||original.endsWith(".ocr.txt")||!names.has(original))throw Error("summary_inventory_invalid");
    const bytes=recordedSize(file.metadata);
    if(bytes===null||bytes>SUMMARY_MAX_SIDECAR_BYTES)throw Error("summary_input_limit");
    total+=bytes;
    if(total>SUMMARY_MAX_INPUT_BYTES)throw Error("summary_input_limit");
    return {name:file.name,bytes};
  });
}
export async function collectSummaryInput(
  prefix:string,files:readonly Sidecar[],download:(name:string)=>Promise<Blob|null>,signal:AbortSignal
):Promise<string>{
  let input=prefix;
  if(byteLength(input)>SUMMARY_MAX_INPUT_BYTES||files.length>SUMMARY_MAX_SIDECARS)throw Error("summary_input_limit");
  for(const [index,file] of files.entries()){
    signal.throwIfAborted();
    if(!safeName(file.name)||!Number.isSafeInteger(file.bytes)||file.bytes<1||file.bytes>SUMMARY_MAX_SIDECAR_BYTES)throw Error("summary_input_limit");
    const blob=await download(file.name);
    signal.throwIfAborted();
    if(!blob||blob.size!==file.bytes||blob.size>SUMMARY_MAX_SIDECAR_BYTES)throw Error("summary_document_changed");
    const text=(await blob.text()).trim();
    signal.throwIfAborted();
    if(!text)continue;
    // Do not send the storage filename (which may contain private references).
    input+="\n\n--- Justificatif "+(index+1)+" ---\n"+text;
    if(byteLength(input)>SUMMARY_MAX_INPUT_BYTES)throw Error("summary_input_limit");
  }
  if(input===prefix)throw Error("summary_no_text");
  return input;
}
/** Read a bounded SSE response; never save truncated or incomplete results.
 * An explicit completed event must be observed. Limits apply to the entire
 * wire response as well as output, not merely a single chunk. */
export async function readBoundedSummary(body:ReadableStream<Uint8Array>,signal:AbortSignal):Promise<string>{
  const reader=body.getReader(), decoder=new TextDecoder();
  let wire=0,buf="",out="",completed=false;
  try{
    while(true){
      signal.throwIfAborted();
      const {done,value}=await reader.read();
      signal.throwIfAborted();
      if(done)break;
      wire+=value.byteLength;
      if(wire>SUMMARY_MAX_WIRE_BYTES)throw Error("summary_output_limit");
      buf+=decoder.decode(value,{stream:true});
      const lines=buf.split("\n");
      buf=lines.pop()??"";
      for(const line of lines){
        if(!line.startsWith("data:"))continue;
        const payload=line.slice(5).trim();
        if(payload==="[DONE]")continue;
        let ev:Record<string,unknown>;
        try{ev=JSON.parse(payload) as Record<string,unknown>;}catch{throw Error("summary_response_invalid");}
        if(!ev||typeof ev!=="object")throw Error("summary_response_invalid");
        if(ev["type"]==="response.failed"||ev["type"]==="response.incomplete"||ev["type"]==="error"||ev["type"]==="response.refusal.delta")throw Error("summary_response_invalid");
        if(ev["type"]==="response.output_text.delta"){
          if(completed||typeof ev["delta"]!=="string")throw Error("summary_response_invalid");
          out+=ev["delta"];
          if(out.length>SUMMARY_MAX_OUTPUT_CHARS)throw Error("summary_output_limit");
        }
        if(ev["type"]==="response.completed"){
          const response=ev["response"];
          if(!response||typeof response!=="object"||(response as Record<string,unknown>)["status"]!=="completed")throw Error("summary_response_invalid");
          completed=true;
        }
      }
    }
    if(!completed||!out.trim()||decoder.decode().length||buf.trim())throw Error("summary_response_invalid");
    return out.trim();
  }finally{
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
