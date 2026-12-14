import {ORIGINAL_MAX_BYTES,type OriginalMedia} from "./original-media";

export type UploadReviewEntry={
  id:string;name:string;byteSize:number;mediaType:OriginalMedia;
  householdId:string|null;reviewAt:string;
};
export type UploadReviewPage={entries:UploadReviewEntry[];complete:boolean};
export type UploadReviewRequest={id:string;reviewAt:string;confirmed:true};
export type UploadReviewReceipt=
  |{status:"published";documentId:string;reviewAt:string}
  |{status:"denied"|"quarantined"};
/** The bound gateway must enforce the selected scope and derive identity
 * from an authenticated session. Browser validation does not grant access. */
export type UploadReviewGateway={
  list:(signal:AbortSignal)=>Promise<UploadReviewPage>;
  preserve:(request:UploadReviewRequest,signal:AbortSignal)=>Promise<UploadReviewReceipt>;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const formats=new Set<string>(["application/pdf","image/jpeg","image/png","image/webp","image/heic","image/heif"]);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const validTime=(v:unknown):v is string=>typeof v==="string"&&v.length<=40&&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
/** Project an authorized server response onto display fields only. Reject
 * malformed, duplicate or wrong-scope rows, not just hide them. Preserve
 * the exact server timestamp, including microseconds, for confirmation. */
export function projectUploadReviews(raw:unknown,householdId:string|null):UploadReviewPage{
  if(!record(raw)||typeof raw["complete"]!=="boolean"||!Array.isArray(raw["entries"])||
    raw["entries"].length>100)throw Error("Invalid review page");
  const entries:UploadReviewEntry[]=[];
  const seen=new Set<string>();
  for(const entry of raw["entries"]){
    if(!record(entry)||typeof entry["id"]!=="string"||!uuid.test(entry["id"])||seen.has(entry["id"])||
      entry["householdId"]!==householdId||typeof entry["name"]!=="string"||
      !entry["name"].trim()||entry["name"].length>255||/[\\/\x00-\x1f\x7f]/.test(entry["name"])||
      typeof entry["byteSize"]!=="number"||!Number.isSafeInteger(entry["byteSize"])||
      entry["byteSize"]<1||entry["byteSize"]>ORIGINAL_MAX_BYTES||
      typeof entry["mediaType"]!=="string"||!formats.has(entry["mediaType"])||!validTime(entry["reviewAt"]))
      throw Error("Invalid pending review");
    seen.add(entry["id"]);
    entries.push({id:entry["id"],name:entry["name"],byteSize:entry["byteSize"],
      mediaType:entry["mediaType"] as OriginalMedia,householdId,reviewAt:entry["reviewAt"]});
  }
  return {entries,complete:raw["complete"]};
}
export function confirmedUploadReview(result:unknown,entry:UploadReviewEntry):boolean{
  return record(result)&&result["status"]==="published"&&result["documentId"]===entry.id&&result["reviewAt"]===entry.reviewAt;
}
