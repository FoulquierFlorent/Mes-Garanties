import {ORIGINAL_MAX_BYTES,type OriginalMedia} from "./original-media";
export type IndependentEntry={
  id:string;name:string;householdId:string|null;byteSize:number;mediaType:OriginalMedia;
  revision:number;visibleLinks:number;canTrash:boolean;
};
export type IndependentPage={entries:IndependentEntry[];nextCursor:string|null};
export type IndependentLibraryGateway={
  list:(cursor:string|null,signal:AbortSignal)=>Promise<IndependentPage>;
  download:(entry:Pick<IndependentEntry,"id"|"revision">,signal:AbortSignal)=>Promise<Blob>;
  trash:(entry:{id:string;revision:number;confirmed:true},signal:AbortSignal)=>Promise<unknown>;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const formats=new Set<string>(["application/pdf","image/jpeg","image/png","image/webp","image/heic","image/heif"]);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const integer=(v:unknown,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max;
export function projectIndependentPage(raw:unknown,householdId:string|null,cursor:string|null):IndependentPage{
  if(!record(raw)||!Array.isArray(raw["entries"])||raw["entries"].length>100)throw Error("Invalid library page");
  let previous=cursor;
  const entries:IndependentEntry[]=[];
  for(const row of raw["entries"]){
    if(!record(row)||typeof row["id"]!=="string"||!uuid.test(row["id"])||
      (previous!==null&&row["id"]<=previous)||row["householdId"]!==householdId||
      typeof row["name"]!=="string"||!row["name"].trim()||row["name"].length>255||/[\\/\x00-\x1f\x7f]/.test(row["name"])||
      !integer(row["byteSize"],ORIGINAL_MAX_BYTES)||row["byteSize"]===0||
      typeof row["mediaType"]!=="string"||!formats.has(row["mediaType"])||
      !integer(row["revision"],Number.MAX_SAFE_INTEGER-1)||!integer(row["visibleLinks"],Number.MAX_SAFE_INTEGER)||
      typeof row["canTrash"]!=="boolean")throw Error("Invalid library document");
    previous=row["id"];
    entries.push({id:row["id"],name:row["name"],householdId,byteSize:row["byteSize"],mediaType:row["mediaType"] as OriginalMedia,
      revision:row["revision"],visibleLinks:row["visibleLinks"],canTrash:row["canTrash"]});
  }
  const next=raw["nextCursor"];
  if(next!==null&&(typeof next!=="string"||!entries.length||next!==previous))throw Error("Invalid library cursor");
  return {entries,nextCursor:next};
}
export function confirmedIndependentTrash(raw:unknown,entry:IndependentEntry):boolean{
  return record(raw)&&raw["status"]==="trashed"&&raw["id"]===entry.id&&raw["revision"]===entry.revision+1&&
    typeof raw["trashedAt"]==="string"&&Number.isFinite(Date.parse(raw["trashedAt"]));
}
