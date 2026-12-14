import type {CommercialSnapshot,CommercialChanges} from "@/lib/commercial-warranty-save";
import {saveCommercialChanges} from "@/lib/commercial-warranty-save";
import {OPTIONAL_WARRANTY_KEYS,isCivilDate} from "@/lib/commercial-warranty";
import type {ItemHistoryGateway} from "@/components/ItemHistoryPanel";
import type {TrashGateway} from "@/components/DocumentTrashPanel";

export const POSSESSION_LABELS={
  unspecified:"Non renseigné",in_possession:"Toujours en ma possession",
  sold:"Vendu",donated:"Donné",discarded:"Mis au rebut",returned:"Retourné définitivement"
} as const;
export type Possession=keyof typeof POSSESSION_LABELS;
export type ManagedItemSnapshot=CommercialSnapshot&{
  name:string;ownerId:string;householdId:string|null;canManage:boolean;
  possession:Possession;possessionDate:string|null;
};
type Target={id:string;revision:number;confirmed:true};
export type PossessionChange={possession:Possession;date:string|null};
export type ManagedItemGateway={
  load:(signal:AbortSignal)=>Promise<ManagedItemSnapshot|null>;
  saveTerms:(request:Target&{changes:CommercialChanges},signal:AbortSignal)=>Promise<ManagedItemSnapshot|null>;
  savePossession:(request:Target&PossessionChange,signal:AbortSignal)=>Promise<ManagedItemSnapshot|null>;
  trash:(request:Target,signal:AbortSignal)=>Promise<unknown>;
  history:ItemHistoryGateway;
  trashGateway:TrashGateway;
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function isPossession(v:unknown):v is Possession{
  return typeof v==="string"&&Object.prototype.hasOwnProperty.call(POSSESSION_LABELS,v);
}
export function validPossessionChange(v:unknown):v is PossessionChange{
  return record(v)&&isPossession(v["possession"])&&
    (v["date"]===null||(v["possession"]!=="unspecified"&&isCivilDate(v["date"])));
}
/** A strict projection for the current authorized item. This is not RLS.
 * Do not pass an actor, arbitrary row patch or internal storage reference
 * to the write gateway. */
export function projectManagedSnapshot(raw:unknown,id:string,householdId:string|null):ManagedItemSnapshot{
  if(!record(raw)||raw["id"]!==id||!uuid.test(id)||raw["householdId"]!==householdId||
    (householdId!==null&&!uuid.test(householdId))||
    typeof raw["ownerId"]!=="string"||!uuid.test(raw["ownerId"])||
    typeof raw["name"]!=="string"||!raw["name"].trim()||raw["name"].length>200||
    typeof raw["revision"]!=="number"||!Number.isSafeInteger(raw["revision"])||raw["revision"]<0||raw["revision"]>=Number.MAX_SAFE_INTEGER||
    typeof raw["canManage"]!=="boolean"||!isCivilDate(raw["purchase_date"])||
    typeof raw["warranty_months"]!=="number"||!Number.isSafeInteger(raw["warranty_months"])||
    !validPossessionChange({possession:raw["possession"],date:raw["possessionDate"]}))
      throw Error("Invalid managed item");
  const years:Partial<Record<`${typeof OPTIONAL_WARRANTY_KEYS[number]}_warranty_years`,number|null>>={};
  for(const key of OPTIONAL_WARRANTY_KEYS){
    const column=`${key}_warranty_years` as const;
    const value=raw[column];
    if(value!==null&&(typeof value!=="number"||!Number.isSafeInteger(value)))throw Error("Invalid legacy warranty");
    years[column]=value as number|null;
  }
  if(!Object.prototype.hasOwnProperty.call(raw,"warranty_details"))throw Error("Missing warranty details");
  return {id,householdId,ownerId:raw["ownerId"],name:raw["name"],revision:raw["revision"],
    canManage:raw["canManage"],purchase_date:raw["purchase_date"],warranty_months:raw["warranty_months"],
    warranty_details:raw["warranty_details"],possession:raw["possession"] as Possession,
    possessionDate:raw["possessionDate"] as string|null,...years};
}
export function verifyNextManagedSnapshot(raw:unknown,previous:ManagedItemSnapshot):ManagedItemSnapshot{
  const next=projectManagedSnapshot(raw,previous.id,previous.householdId);
  if(next.revision!==previous.revision+1||next.ownerId!==previous.ownerId||!next.canManage||
    next.warranty_months!==previous.warranty_months||next.purchase_date!==previous.purchase_date)
      throw Error("Unexpected item receipt");
  return next;
}
export async function saveManagedCommercial(gateway:ManagedItemGateway,previous:ManagedItemSnapshot,changes:CommercialChanges,signal:AbortSignal){
  if(!previous.canManage)throw Error("Read-only item");
  // Use the existing form's validated persistence contract. The full patch
  // is never transported to the privileged worker; only explicit terms.
  const result=await saveCommercialChanges({
    compareAndSet:async(id,revision,_patch,requestSignal)=>{
      const next=await gateway.saveTerms({id,revision,changes,confirmed:true},requestSignal);
      if(next===null)return null;
      const verified=verifyNextManagedSnapshot(next,previous);
      if(verified.possession!==previous.possession||verified.possessionDate!==previous.possessionDate)
        throw Error("Unexpected possession change");
      return verified;
    }
  },previous,changes,signal);
  return result.status==="saved"?{status:"saved" as const,snapshot:verifyNextManagedSnapshot(result.snapshot,previous)}:result;
}
export function confirmedItemTrash(raw:unknown,previous:ManagedItemSnapshot):boolean{
  return record(raw)&&raw["status"]==="trashed"&&raw["id"]===previous.id&&
    raw["revision"]===previous.revision+1&&typeof raw["trashedAt"]==="string"&&Number.isFinite(Date.parse(raw["trashedAt"]));
}
