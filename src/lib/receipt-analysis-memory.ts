import type { ScanFields } from "@/lib/scan";

export const RECEIPT_MEMORY_TTL_MS=5*60*1000;
const MAX_ENTRIES=3;
const MAX_PREPARED_LENGTH=8_000_000;
const validKey=(key:string)=>/^[a-f0-9]{64}$/.test(key);
const fieldsCopy=(fields:ScanFields):ScanFields=>({...fields});
type Entry={userId:string;key:string;expires:number;fields:ScanFields};

/** Instance-local memory. No singleton, persistence, original bytes, OCR,
 * tokens, filenames, or sharing between mounted scanners. Results expire
 * after five minutes and are cleared on account/consent lifecycle events. */
export function createReceiptAnalysisMemory(now:()=>number=Date.now){
  let generation=0;
  let entries:Entry[]=[];
  function invalidate(){generation++;entries=[];}
  function prune(){const time=now();entries=entries.filter(entry=>entry.expires>time);}
  function get(userId:string,key:string,expectedGeneration:number):ScanFields|null{
    if(!userId||!validKey(key)||expectedGeneration!==generation)return null;
    prune();
    const entry=entries.find(x=>x.userId===userId&&x.key===key);
    return entry?fieldsCopy(entry.fields):null;
  }
  function put(userId:string,key:string,expectedGeneration:number,fields:ScanFields){
    if(!userId||!validKey(key)||expectedGeneration!==generation||!fields.name?.trim())return;
    prune();
    entries=entries.filter(x=>!(x.userId===userId&&x.key===key));
    entries.unshift({userId,key,expires:now()+RECEIPT_MEMORY_TTL_MS,fields:fieldsCopy(fields)});
    entries=entries.slice(0,MAX_ENTRIES);
  }
  function forget(userId:string,key:string){entries=entries.filter(x=>!(x.userId===userId&&x.key===key));}
  return {invalidate,get,put,forget,generation:()=>generation};
}

type Digest=(bytes:Uint8Array<ArrayBuffer>)=>Promise<ArrayBuffer>;
/** Hash the actual prepared media sent to the ordinary reader. An unavailable
 * WebCrypto implementation disables reuse, never guesses from filename/size. */
export async function fingerprintPreparedReceipt(dataUrl:string,digest:Digest=bytes=>crypto.subtle.digest("SHA-256",bytes)):Promise<string|null>{
  if(!dataUrl||dataUrl.length>MAX_PREPARED_LENGTH)return null;
  try{
    const bytes=new TextEncoder().encode(dataUrl);
    const hash=await digest(bytes);
    if(hash.byteLength!==32)return null;
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
  }catch{return null;}
}
