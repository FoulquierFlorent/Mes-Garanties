// LOCAL ONLY. Bridge existing UI contracts to actual public.items on a
// disposable schema. Trusted execute callback is supplied by the CI fixture;
// no service credential is present in this read client.
import {createClient} from "@supabase/supabase-js";
import {projectManagedSnapshot,verifyNextManagedSnapshot,validPossessionChange,confirmedItemTrash} from "../../src/lib/managed-item.ts";
import {buildCommercialPatch} from "../../src/lib/commercial-warranty-save.ts";
import {OPTIONAL_WARRANTY_KEYS,parseCommercialTerm} from "../../src/lib/commercial-warranty.ts";
import {projectHistoryPage} from "../../src/lib/item-history.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ordinaryActions=new Set(["warranty_metadata","repair_added","repair_edited","repair_removed","item_trashed","item_restored","possession_changed"]);
const warrantyKeys=new Set(OPTIONAL_WARRANTY_KEYS);
export function createActualManagedItem({api,anonKey,accessToken,expectedUserId,householdId,itemId,execute,library,historyLimit=100}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
  if(!uuid.test(itemId)||!uuid.test(expectedUserId)||(householdId!==null&&!uuid.test(householdId))||
    !Number.isSafeInteger(historyLimit)||historyLimit<1||historyLimit>100)throw Error("Invalid managed item scope");
  const client=createClient(api,anonKey,{global:{headers:{Authorization:"Bearer "+accessToken}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const db=client.schema("mg_document_bridge");
  const scope=q=>householdId===null?q.is("household_id",null):q.eq("household_id",householdId);
  async function check(signal){
    signal.throwIfAborted();
    const r=await client.auth.getUser(accessToken);
    signal.throwIfAborted();
    if(r.error||r.data.user?.id!==expectedUserId)throw Error("Session unavailable");
    if(householdId!==null){
      const m=await client.from("household_members").select("household_id").eq("user_id",expectedUserId)
        .eq("household_id",householdId).abortSignal(signal).maybeSingle();
      signal.throwIfAborted();
      if(m.error||m.data?.household_id!==householdId)throw Error("Scope unavailable");
    }
  }
  async function load(signal){
    await check(signal);
    const fields="id,name,user_id,household_id,purchase_date,warranty_months,store_warranty_years,brand_warranty_years,constructor_warranty_years,extension_warranty_years,repair_warranty_years,warranty_details,bridge_edit_revision,bridge_managed_edits,bridge_possession,bridge_possession_date";
    const first=await scope(client.from("items").select(fields).eq("id",itemId).eq("bridge_managed_edits",true).is("bridge_trashed_at",null)).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    if(first.error)throw Error("Item unavailable");
    if(!first.data){await check(signal);return null;}
    const r=first.data;
    const meta=await scope(db.from("active_items").select("id,household_id,bridge_edit_revision,can_manage").eq("id",itemId)).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    await check(signal);
    if(meta.error||!meta.data||meta.data.id!==itemId||meta.data.household_id!==householdId||meta.data.bridge_edit_revision!==r.bridge_edit_revision)
      throw Error("Item changed");
    return projectManagedSnapshot({...r,ownerId:r.user_id,householdId:r.household_id,revision:r.bridge_edit_revision,
      canManage:meta.data.can_manage,possession:r.bridge_possession,possessionDate:r.bridge_possession_date},itemId,householdId);
  }
  async function before(request,signal){
    if(request.confirmed!==true||request.id!==itemId||!Number.isSafeInteger(request.revision)||request.revision<0)return null;
    const current=await load(signal);
    return current?.canManage&&current.revision===request.revision?current:null;
  }
  async function save(request,operation,signal){
    const baseline=await before(request,signal);
    if(!baseline)return null;
    let payload;
    if(operation==="terms"){
      buildCommercialPatch(baseline.warranty_details,request.changes);
      payload={changes:Object.fromEntries(Object.entries(request.changes).map(([key,term])=>[key,parseCommercialTerm(term)]))};
    }else{
      if(!validPossessionChange({possession:request.possession,date:request.date}))return null;
      payload={possession:request.possession,date:request.date};
    }
    signal.throwIfAborted();
    const receipt=await execute({operation,itemId,ownerId:baseline.ownerId,householdId,revision:baseline.revision,...payload},accessToken,signal);
    signal.throwIfAborted();
    if(receipt===null)return null;
    if(receipt.status!=="saved"||receipt.id!==itemId||receipt.revision!==baseline.revision+1)throw Error("Unconfirmed edit");
    const fresh=await load(signal);
    if(!fresh)throw Error("Unconfirmed readback");
    return verifyNextManagedSnapshot(fresh,baseline);
  }
  return {
    load,
    saveTerms:(request,signal)=>save(request,"terms",signal),
    savePossession:(request,signal)=>save(request,"possession",signal),
    async trash(request,signal){
      const baseline=await before(request,signal);
      if(!baseline)return null;
      // Use the existing verified item lifecycle gateway, not a DELETE.
      const receipt=await library.trashItem(request,signal);
      signal.throwIfAborted();
      if(!confirmedItemTrash(receipt,baseline))return null;
      await check(signal);
      return receipt;
    },
    history:{
      async list(requestedId,signal){
        if(requestedId!==itemId)throw Error("Invalid history scope");
        const baseline=await load(signal);
        if(!baseline)throw Error("Active item unavailable");
        const result=await db.from("item_edit_history").select("item_id,revision,actor_id,action,changed_keys,changed_at")
          .eq("item_id",itemId).order("revision",{ascending:false}).limit(historyLimit+1).abortSignal(signal);
        signal.throwIfAborted();
        if(result.error||!Array.isArray(result.data)||result.data.length>historyLimit+1)throw Error("History unavailable");
        const fresh=await load(signal);
        if(!fresh||fresh.revision!==baseline.revision||fresh.ownerId!==baseline.ownerId)throw Error("History changed");
        const rows=result.data.slice(0,historyLimit).map(row=>{
          if(row.item_id!==itemId||row.revision>baseline.revision||!Array.isArray(row.changed_keys)||!row.changed_keys.length||row.changed_keys.length>10)
            throw Error("Invalid history row");
          let changes;
          if(row.action==="commercial_terms"){
            if(row.changed_keys.some(key=>!warrantyKeys.has(key))||new Set(row.changed_keys).size!==row.changed_keys.length)throw Error("Invalid history keys");
            changes=row.changed_keys.map(key=>({key,changed:true}));
          }else{
            if(!ordinaryActions.has(row.action))throw Error("Invalid action");
            changes=[{key:row.action}];
          }
          return {item_id:row.item_id,revision:row.revision,actor_id:row.actor_id,changed_at:row.changed_at,changes};
        });
        const complete=result.data.length<=historyLimit;
        projectHistoryPage(rows,itemId,complete);
        return {rows,complete};
      }
    },
    trashGateway:{list:signal=>library.listTrash(signal),restore:(entry,signal)=>library.restore(entry,signal)}
  };
}
