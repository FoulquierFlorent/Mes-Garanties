import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Item } from "@/lib/items";
import { validateBackupAccess } from "@/lib/document-backup-access";

type EditableField = "warranty_details"|"repairs"|"replacement_letter"|"return_status"|"return_sent_date"|"return_tracking"|"return_notes"|
  "warranty_months"|"store_warranty_years"|"brand_warranty_years"|"constructor_warranty_years"|"extension_warranty_years"|"repair_warranty_years"|
  "purchase_date"|"order_date"|"order_number"|"name"|"category"|"brand"|"store"|"description"|"price";
export type ItemEditPatch=Partial<Pick<Item,EditableField>>;
const editable=new Set<string>(["warranty_details","repairs","replacement_letter","return_status","return_sent_date","return_tracking","return_notes",
  "warranty_months","store_warranty_years","brand_warranty_years","constructor_warranty_years","extension_warranty_years","repair_warranty_years",
  "purchase_date","order_date","order_number","name","category","brand","store","description","price"]);
// Only bounded non-text scalar fields go in the conditional query URL.
// Contract contents, notes, letters and historical JSON never enter URL filters.
const conditional=new Set<EditableField>(["return_status","return_sent_date","warranty_months","store_warranty_years","brand_warranty_years",
  "constructor_warranty_years","extension_warranty_years","repair_warranty_years","purchase_date","order_date","price"]);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
function canonical(value:unknown):string|undefined {
  return JSON.stringify(value,(_key,v:unknown)=>{
    if(v!==null&&typeof v==="object"&&!Array.isArray(v)){
      const record=v as Record<string,unknown>;
      return Object.fromEntries(Object.keys(record).sort().map(key=>[key,record[key]]));
    }
    return v;
  });
}
export function sameItemValue(a:unknown,b:unknown):boolean {return canonical(a)===canonical(b);}
export class ItemEditError extends Error {
  constructor(public readonly code:"changed"|"access"|"unconfirmed"|"invalid"){
    super(code);this.name="ItemEditError";
  }
}
export function itemEditMessage(error:unknown):string {
  return error instanceof ItemEditError&&error.code==="changed"?
    "La fiche a changé depuis l’ouverture. Votre saisie n’est pas enregistrée : vérifiez la fiche et réessayez.":
    "Enregistrement non confirmé. Vérifiez la fiche avant de réessayer ; vos documents ne sont pas supprimés.";
}
function scope(item:Item){return {id:item.id,user_id:item.user_id,household_id:item.household_id};}
async function currentUser(expected?:string):Promise<string>{
  const {data,error}=await supabase.auth.getUser();
  if(error||!data.user?.id||(expected!==undefined&&data.user.id!==expected))throw new ItemEditError("access");
  const session=await supabase.auth.getSession();
  if(session.error||session.data.session?.user.id!==data.user.id)throw new ItemEditError("access");
  return data.user.id;
}
async function checkScope(snapshot:Item,actor:string){
  try{await validateBackupAccess(actor,[snapshot.id],undefined,[scope(snapshot)]);}
  catch{throw new ItemEditError("access");}
}
function verifyExpected(snapshot:Item,latest:Item,fields:readonly EditableField[]){
  if(latest.id!==snapshot.id||latest.user_id!==snapshot.user_id||latest.household_id!==snapshot.household_id)
    throw new ItemEditError("access");
  for(const field of fields){
    if(!editable.has(field)||!own(snapshot,field)||!own(latest,field))throw new ItemEditError("invalid");
    if(!sameItemValue(snapshot[field],latest[field]))throw new ItemEditError("changed");
  }
}
/** Read-only preflight for an edit. The historical JSON columns have no
 * revision and their contents may contain private text: do NOT place their
 * values in PostgREST URL filters. This detects already-stale forms but
 * cannot serialize concurrent JSON writers or replace server-side RLS. */
export async function inspectItemEdit(snapshot:Item,fields:readonly EditableField[],expectedActor?:string){
  const actor=await currentUser(expectedActor);
  await checkScope(snapshot,actor);
  const {data,error}=await supabase.from("items").select("*").eq("id",snapshot.id).maybeSingle();
  if(error||!data)throw new ItemEditError("access");
  verifyExpected(snapshot,data,fields);
  await currentUser(actor);
  return actor;
}
/** Conditional write on safe scalar columns and scope, and confirmation
 * of the returned row. JSON/free-text conflicts still require a future
 * revision-aware server transaction; there is no automatic conflict merge. */
export async function saveCheckedItem(snapshot:Item,patch:ItemEditPatch,dependencies:readonly EditableField[]=[],expectedActor?:string):Promise<void>{
  const keys=Object.keys(patch) as EditableField[];
  if(!keys.length||keys.some(key=>!editable.has(key)||patch[key]===undefined))throw new ItemEditError("invalid");
  const fields=[...new Set([...keys,...dependencies])];
  const actor=await inspectItemEdit(snapshot,fields,expectedActor);
  let query=supabase.from("items").update(patch).eq("id",snapshot.id).eq("user_id",snapshot.user_id);
  query=snapshot.household_id===null?query.is("household_id",null):query.eq("household_id",snapshot.household_id);
  for(const field of fields){
    if(!conditional.has(field))continue;
    const value=snapshot[field];
    if(value===null)query=query.is(field,null);
    else if(typeof value==="number"&&Number.isFinite(value)||typeof value==="string"&&value.length<=32)
      query=query.filter(field,"eq",value);
    else throw new ItemEditError("invalid");
  }
  await currentUser(actor);
  const {data,error}=await query.select("*").maybeSingle();
  if(error||!data||data.id!==snapshot.id||data.user_id!==snapshot.user_id||data.household_id!==snapshot.household_id||
    keys.some(key=>!sameItemValue(data[key],patch[key])))throw new ItemEditError("unconfirmed");
  await checkScope(snapshot,actor);
  await currentUser(actor);
}
/** Keep unknown keys in a historical detail instead of replacing its entire
 * object. A malformed record is not an empty record. */
export function mergeWarrantyDetail(details:unknown,key:string,patch:Record<string,Json|undefined>):NonNullable<Json>{
  const permitted=["base","store","brand","constructor","extension","repair","damage_theft_insurance"];
  if(!permitted.includes(key))throw new ItemEditError("invalid");
  if(details!=null&&(typeof details!=="object"||Array.isArray(details)))throw new ItemEditError("invalid");
  const root=(details??{}) as Record<string,Json|undefined>;
  const old=own(root,key)?root[key]:undefined;
  if(old!=null&&(typeof old!=="object"||Array.isArray(old)))throw new ItemEditError("invalid");
  return {...root,[key]:{...(old as Record<string,Json|undefined>|undefined??{}),...patch}};
}
