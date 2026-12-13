import { isCivilDate } from "@/lib/commercial-warranty";

export type DuplicateScope = { kind: "personal" | "household"; id: string };
export type DuplicateObject = {
  id?: string;
  scope: DuplicateScope;
  name: string;
  brand?: string | null;
  store?: string | null;
  price?: string | number | null;
  purchaseDate?: string | null;
  orderNumber?: string | null;
  description?: string | null;
};
export type DuplicateCandidate = { id: string; name: string; strength: "strong" | "possible"; reasons: string[] };
export type DuplicateDocument = {
  id: string; scope: DuplicateScope; kind: "original" | "ocr";
  sha256: string; byteSize: number; name: string;
};
const validScope = (s: DuplicateScope) => (s.kind==="personal"||s.kind==="household")&&typeof s.id==="string"&&s.id.trim().length>0;
const sameScope = (a:DuplicateScope,b:DuplicateScope) => validScope(a)&&validScope(b)&&a.kind===b.kind&&a.id===b.id;
const text = (s:unknown) => typeof s==="string" ? s.normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ") : "";
// Identifiers retain punctuation and leading zeroes; they are not fuzzy matches.
function identifier(s:unknown):string {
  if(typeof s!=="string")return "";
  const v=s.normalize("NFC").trim().toUpperCase().replace(/\s+/g," ");
  return v.length>=3&&v.length<=200&&!["N/A","INCONNU","UNKNOWN","NON RENSEIGNÉ","NONE","SANS","NÉANT"].includes(v)&&!/^0+$/.test(v)?v:"";
}
function labelledValue(description:unknown,label:RegExp):string {
  if(typeof description!=="string")return "";
  const values=new Set(description.split(/\r?\n/).flatMap(line=>{
    const match=label.exec(line); const v=identifier(match?.[1]);return v?[v]:[];
  }));
  return values.size===1?[...values][0]!:"";
}
const serial = (x:DuplicateObject) => labelledValue(x.description,/^\s*(?:Numéro de série|Numero de serie|Serial number|S\/N)\s*:\s*(.+)$/i);
const model = (x:DuplicateObject) => labelledValue(x.description,/^\s*(?:Modèle|Modele|Model|Référence produit|Reference produit)\s*:\s*(.+)$/i);
function cents(value:unknown):number|null{
  if(typeof value!=="string"&&typeof value!=="number")return null;
  const raw=String(value).trim();
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))return null;
  const [whole,fraction=""]=raw.replace(",",".").split(".");
  const n=Number(whole)*100+Number(fraction.padEnd(2,"0"));
  return Number.isSafeInteger(n)?n:null;
}
const equalKnown = (a:string,b:string) => !!a&&!!b&&a===b;
const conflictKnown = (a:string,b:string) => !!a&&!!b&&a!==b;
function compareObject(draft:DuplicateObject,other:DuplicateObject):DuplicateCandidate|null{
  if(!other.id||other.id===draft.id||!sameScope(draft.scope,other.scope))return null;
  const aSerial=serial(draft),bSerial=serial(other);
  const aBrand=text(draft.brand),bBrand=text(other.brand);
  const aModel=model(draft),bModel=model(other);
  if(conflictKnown(aSerial,bSerial)||conflictKnown(aBrand,bBrand)||conflictKnown(aModel,bModel))return null;
  const sameName=equalKnown(text(draft.name),text(other.name));
  const sameBrand=equalKnown(aBrand,bBrand);
  const sameModel=equalKnown(aModel,bModel);
  const sameProduct=sameName||(sameBrand&&sameModel);
  const sameSerial=equalKnown(aSerial,bSerial);
  const sameStore=equalKnown(text(draft.store),text(other.store));
  const sameOrder=sameStore&&equalKnown(identifier(draft.orderNumber),identifier(other.orderNumber));
  const sameDate=isCivilDate(draft.purchaseDate)&&isCivilDate(other.purchaseDate)&&draft.purchaseDate===other.purchaseDate;
  const p=cents(draft.price),q=cents(other.price);
  const samePrice=p!==null&&q!==null&&p===q;
  if(sameSerial&&(sameProduct||sameBrand||sameModel))return {id:other.id,name:other.name,strength:"strong",reasons:["Même numéro de série renseigné",...(sameBrand?["Même marque"]:[]),...(sameName?["Même nom"]:[]),...(sameModel?["Même référence produit"]:[])]};
  // A shared invoice, even with identical line items, can represent multiple
  // legitimately purchased units. All non-serial matches remain suggestions.
  if(sameProduct&&((sameOrder&&(sameDate||samePrice))||(sameStore&&sameDate&&samePrice))){
    return {id:other.id,name:other.name,strength:"possible",reasons:[sameName?"Même nom":"Même marque et référence produit",...(sameOrder?["Même référence d’achat chez le même vendeur"]:["Même vendeur"]),...(sameDate?["Même date d’achat"]:[]),...(samePrice?["Même prix"]:[])]};
  }
  return null;
}
export function findObjectDuplicates(draft:DuplicateObject,rows:readonly DuplicateObject[]):DuplicateCandidate[]{
  const out:DuplicateCandidate[]=[];
  const idCounts=new Map<string,number>();
  for(const row of rows)if(row.id&&sameScope(draft.scope,row.scope))idCounts.set(row.id,(idCounts.get(row.id)??0)+1);
  for(const row of rows){
    if(!row.id||idCounts.get(row.id)!==1)continue;
    const candidate=compareObject(draft,row);
    if(candidate)out.push(candidate);
  }
  return out.sort((a,b)=>Number(b.strength==="strong")-Number(a.strength==="strong")||a.id.localeCompare(b.id));
}
const validHash=(v:string)=>/^[a-f0-9]{64}$/.test(v);
function validDocument(d:DuplicateDocument){
  return d.kind==="original"&&!/\.ocr\.txt$/i.test(d.name)&&validScope(d.scope)&&validHash(d.sha256)&&Number.isSafeInteger(d.byteSize)&&d.byteSize>0;
}
/** Only authoritative verified hashes from the same authorized scope.
 * An exact byte match does not imply the same object or permission to merge. */
export function findIdenticalDocuments(draft:DuplicateDocument,rows:readonly DuplicateDocument[]):DuplicateDocument[]{
  if(!validDocument(draft))return [];
  const counts=new Map<string,number>();
  for(const row of rows)if(sameScope(row.scope,draft.scope))counts.set(row.id,(counts.get(row.id)??0)+1);
  return rows.filter(row=>row.id&&row.id!==draft.id&&counts.get(row.id)===1&&validDocument(row)&&sameScope(row.scope,draft.scope)&&row.sha256===draft.sha256&&row.byteSize===draft.byteSize);
}
export const MAX_LOCAL_FINGERPRINT_BYTES=8*1024*1024;
type Digest=(bytes:ArrayBuffer)=>Promise<ArrayBuffer>;
function readBytes(blob:Blob):Promise<ArrayBuffer>{
  if(typeof blob.arrayBuffer==="function")return blob.arrayBuffer();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>reader.result instanceof ArrayBuffer?resolve(reader.result):reject(Error("file_read_failed"));
    reader.onerror=()=>reject(Error("file_read_failed"));
    reader.onabort=()=>reject(Error("file_read_aborted"));
    reader.readAsArrayBuffer(blob);
  });
}
/** Local computation only, no upload, AI, OCR, or external request. */
export async function fingerprintOriginal(blob:Blob,signal:AbortSignal,digest:Digest=(bytes)=>crypto.subtle.digest("SHA-256",bytes)):Promise<{sha256:string;byteSize:number}|null>{
  signal.throwIfAborted();
  if(!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>MAX_LOCAL_FINGERPRINT_BYTES)return null;
  const bytes=await readBytes(blob);
  signal.throwIfAborted();
  if(bytes.byteLength!==blob.size)throw Error("file_size_changed");
  const hashed=await digest(bytes);
  signal.throwIfAborted();
  const sha256=Array.from(new Uint8Array(hashed),b=>b.toString(16).padStart(2,"0")).join("");
  if(!validHash(sha256))throw Error("fingerprint_invalid");
  return {sha256,byteSize:bytes.byteLength};
}
