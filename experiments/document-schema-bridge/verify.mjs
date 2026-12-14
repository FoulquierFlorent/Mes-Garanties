// LOCAL ONLY. Actual checked-in application migrations, synthetic users/files.
import {readFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {PDFDocument} from "pdf-lib";
import {createActualSchemaLibrary} from "./gateway.mjs";
import {createActualManagedItem} from "./managed-item-gateway.mjs";
import {createLocalPersonalErasure} from "./personal-erasure-gateway.mjs";
import {createLocalAccountErasureReview,createLocalSimpleDeparture,createLocalSharedHandoff} from "./account-erasure-review.mjs";
import {saveManagedCommercial} from "../../src/lib/managed-item.ts";
import {projectHistoryPage} from "../../src/lib/item-history.ts";
import {classifyOriginal} from "../../src/lib/original-media.ts";
import {planAccountDeletion} from "../../src/lib/account-deletion.ts";
if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||!process.env.BRIDGE_STATUS_PATH)throw Error("Disposable schema bridge only");
const config=Object.fromEntries(readFileSync(process.env.BRIDGE_STATUS_PATH,"utf8").split(/\r?\n/).flatMap(line=>{
  const m=/^([A-Z_]+)=(?:"([^"]*)"|([^\r\n]*))$/.exec(line);return m?[[m[1],m[2]??m[3]]]:[];
}));
const api=config.API_URL;
if(!api||!/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api)||!config.ANON_KEY||!config.SERVICE_ROLE_KEY)throw Error("Only disposable loopback allowed");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const service=createClient(api,config.SERVICE_ROLE_KEY,opts);
const db=service.schema("mg_document_bridge");
const pub=service.from.bind(service);
const sig=()=>new AbortController().signal;
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
let count=0;
function check(condition,label){assert.ok(condition,label);console.log("BRIDGE OK "+(++count)+" "+label);}
function ok(r,label){if(r.error)throw Error(label+": "+r.error.message);return r.data;}
async function account(){
  const email=randomUUID()+"@example.test",password="Lab-only-"+randomUUID();
  const created=ok(await service.auth.admin.createUser({email,password,email_confirm:true}),"create synthetic user");
  const client=createClient(api,config.ANON_KEY,opts);
  const signed=ok(await client.auth.signInWithPassword({email,password}),"authenticate synthetic user");
  assert.equal(created.user.id,signed.user.id);
  return {id:created.user.id,client,token:signed.session.access_token,email};
}
async function pdf(text){
  const d=await PDFDocument.create();d.addPage([300,180]).drawText("FICTIF "+text,{x:20,y:80,size:12});return Buffer.from(await d.save());
}
async function rows(client,schema,table,id){
  let q=client.schema(schema).from(table).select("*");
  if(id)q=q.eq("id",id);return ok(await q,"read "+table);
}
async function bytes(client,bucket,path){
  const r=await client.storage.from(bucket).download(path);
  return r.error||!r.data?null:Buffer.from(await r.data.arrayBuffer());
}
async function bucket(name){
  const current=await service.storage.getBucket(name);
  if(current.error)ok(await service.storage.createBucket(name,{public:false,fileSizeLimit:"8MB"}),"create private local bucket");
  else assert.equal(current.data.public,false);
}
const [a,b,c,d]=await Promise.all(Array.from({length:4},()=>account()));
const H=randomUUID(),K=randomUUID();
ok(await pub("households").insert([{id:H,name:"Foyer fictif",created_by:a.id},{id:K,name:"Autre foyer fictif",created_by:d.id}]),"actual households");
ok(await pub("household_members").insert([{household_id:H,user_id:a.id},{household_id:H,user_id:b.id},{household_id:H,user_id:c.id},{household_id:K,user_id:d.id}]),"actual memberships");
const IH=randomUUID(),IP=randomUUID(),IK=randomUUID(),IB=randomUUID();
const date=new Date().toISOString().slice(0,10);
ok(await pub("items").insert([
 {id:IH,user_id:b.id,household_id:H,name:"Objet historique partagé",purchase_date:date},
 {id:IP,user_id:b.id,household_id:null,name:"Objet historique personnel",purchase_date:date},
 {id:IK,user_id:d.id,household_id:K,name:"Objet autre foyer",purchase_date:date},
 {id:IB,user_id:a.id,household_id:H,name:"Objet du créateur",purchase_date:date}
]),"actual public items");
const item=(await rows(service,"public","items",IH))[0];
check(item.user_id===b.id&&item.household_id===H&&item.bridge_scope_key==="h:"+H,"candidate uses actual item ownership and household columns");
check((await rows(a.client,"public","items",IH)).length===1&&(await rows(d.client,"public","items",IH)).length===0,"existing household item policy applied from migration 0031");
const beforePlan=ok(await a.client.rpc("get_household_effective_plan",{_household_id:H}),"effective plan before bridge");
await bucket("receipts");await bucket("item-photos");await bucket("mg-bridge-originals");
const original=await pdf("facture historique du foyer"),privateOriginal=await pdf("facture personnelle"),otherOriginal=await pdf("facture autre foyer");
const oldPath=IH+"/facture-fictive.pdf";
ok(await b.client.storage.from("receipts").upload(oldPath,original,{contentType:"application/pdf",upsert:false}),"actual legacy receipt upload");
check((await bytes(a.client,"receipts",oldPath))?.equals(original),"existing receipt readable by current member");
check(await bytes(d.client,"receipts",oldPath)===null,"existing receipt remains private to household");

// Trusted test fixture, not a production transfer endpoint. The fixture
// has explicit verified ownership. It never infers it from a filename.
async function register(owner,household,content,name){
  const id=randomUUID(),mime=classifyOriginal(name,content);
  assert.ok(mime);
  ok(await service.storage.from("mg-bridge-originals").upload("documents/"+id,content,{contentType:mime,upsert:false}),"write separate verified copy");
  const read=await bytes(service,"mg-bridge-originals","documents/"+id);
  assert.ok(read?.equals(content));
  ok(await db.from("documents").insert({id,owner_id:owner.id,household_id:household,original_name:name,
    byte_size:read.length,sha256:hash(read),media_type:mime}),"register verified original");
  return id;
}
const copied=await bytes(b.client,"receipts",oldPath);
assert.ok(copied?.equals(original));
const dh=await register(b,H,copied,"facture-fictive.pdf");
const dp=await register(b,null,privateOriginal,"personnelle.pdf");
const dk=await register(d,K,otherOriginal,"autre.pdf");
const freeStanding=await register(a,H,original,"sans-objet.pdf");
const link=async(user,documentId,itemId,householdId)=>{
  const verified=ok(await service.auth.getUser(user.token),"verify link actor").user;
  assert.equal(verified.id,user.id);
  return ok(await db.rpc("link_existing_item",{p_actor:verified.id,p_document:documentId,p_item:itemId,p_household:householdId}),"link actual item");
};
check(await link(b,dh,IH,H)===true&&await link(b,dp,IP,null)===true,"verified member links original to actual own item");
check(await link(c,dh,IH,H)===false,"ordinary member cannot manage another uploader's original in conservative mapping");
check(await link(a,dh,IB,H)===true,"current household creator can link within same household");
check(await link(a,dh,IK,H)===false&&await link(b,dp,IH,H)===false,"cross-household and personal links refused");
check((await db.from("links").insert({document_id:dh,item_id:IK,scope_key:"h:"+H})).error!==null,"composite foreign key rejects even privileged cross-scope link");
check((await b.client.schema("mg_document_bridge").from("links").insert({document_id:dh,item_id:IH,scope_key:"h:"+H})).error!==null,"client cannot bypass trusted link operation");
check((await b.client.schema("mg_document_bridge").from("documents").update({trashed_at:new Date().toISOString()}).eq("id",dh)).error!==null,"client cannot bypass lifecycle transaction");
check((await b.client.storage.from("mg-bridge-originals").upload("documents/"+randomUUID(),original,{contentType:"application/pdf"})).error!==null,"direct client cannot write independent bucket");
check((await b.client.schema("mg_document_bridge").rpc("change_document_state",{p_actor:b.id,p_document:dh,p_household:H,p_revision:0,p_expected_trash:null,p_trash:true})).error!==null,"client cannot forge privileged lifecycle actor");
check((await pub("items").delete().eq("id",IH)).error!==null,"legacy direct deletion cannot destroy linked actual item");
check((await b.client.from("items").update({household_id:H}).eq("id",IP)).error!==null,"legacy transfer cannot move linked personal item into household");
check((await rows(service,"public","items",IP))[0].household_id===null,"blocked scope change preserves original personal item");
check((await bytes(b.client,"receipts",oldPath))?.equals(original),"legacy source unchanged after independent copy and blocked legacy operations");

// Actual older RPCs automatically move personal items into a household.
// Verify that the compatibility fence rolls the entire operation back,
// not just the item UPDATE. No older behavior is silently enabled.
const personalPath=IP+"/personnelle-fictive.pdf";
ok(await b.client.storage.from("receipts").upload(personalPath,privateOriginal,{contentType:"application/pdf",upsert:false}),"legacy personal original fixture");
const oldHouseholds=ok(await pub("households").select("id").eq("created_by",b.id),"creator inventory before attempted join");
const createdLegacy=await b.client.rpc("create_household",{_name:"Foyer fictif non transféré"});
check(createdLegacy.error?.code==="23503","legacy create household refuses automatic transfer of linked personal item");
check(ok(await pub("households").select("id").eq("created_by",b.id),"creator inventory after refused create").length===oldHouseholds.length,"failed legacy create rolls back newly created household");
const externalHousehold=(await rows(service,"public","households",K))[0];
const joinLegacy=await b.client.rpc("join_household",{_code:externalHousehold.invite_code});
check(joinLegacy.error?.code==="23503","legacy join household cannot silently transfer linked private item");
check(ok(await pub("household_members").select("user_id").eq("household_id",K).eq("user_id",b.id),"membership after refused join").length===0,"failed legacy join rolls back membership");
const inviteToken=randomUUID();
ok(await pub("household_invitations").insert({household_id:K,email:b.email,token:inviteToken,invited_by:d.id}),"synthetic invitation");
const acceptLegacy=await b.client.rpc("accept_household_invitation",{_token:inviteToken});
check(acceptLegacy.error?.code==="23503","legacy invitation acceptance cannot silently transfer linked private item");
const invitation=ok(await pub("household_invitations").select("status,accepted_by").eq("token",inviteToken).single(),"invitation after refused acceptance");
check(invitation.status==="pending"&&invitation.accepted_by===null&&ok(await pub("household_members").select("user_id").eq("household_id",K).eq("user_id",b.id),"membership after refused invitation").length===0,"failed invitation rolls back acceptance and membership");
check((await rows(service,"public","items",IP))[0].household_id===null&&await bytes(d.client,"receipts",personalPath)===null,"private item and legacy original never become shared implicitly");
check((await bytes(b.client,"receipts",personalPath))?.equals(privateOriginal)&&
 (await bytes(b.client,"mg-bridge-originals","documents/"+dp))?.equals(privateOriginal),"both copies of linked private original remain unchanged");

// Test the real legacy planner without running its destructive workflow.
// It would schedule IP for file deletion before the protected item delete
// fails. A separate service-only point-in-time inspection exposes this
// incompatibility; it must not be used as approval to erase a real account.
const actualMine=ok(await pub("items").select("id,user_id,household_id").eq("user_id",b.id),"legacy account erasure input");
const legacyErase=planAccountDeletion(b.id,actualMine,new Set());
check(legacyErase.deleteItemIds.includes(IP)&&!legacyErase.deleteItemIds.includes(IH),"existing erasure planner selects personal item and retains shared item");
check((await b.client.schema("mg_document_bridge").rpc("inspect_legacy_erasure_blockers",{p_actor:b.id})).error!==null,"legacy erasure diagnostic inaccessible to direct clients");
const inspectedUser=ok(await service.auth.getUser(b.token),"verify synthetic erasure diagnostic actor").user;
const blockers=ok(await db.rpc("inspect_legacy_erasure_blockers",{p_actor:inspectedUser.id}),"inspect erasure blockers");
check(blockers.hasKnownBlockers===true&&blockers.linkedLegacyItems===1&&blockers.personalOriginals===1&&blockers.sharedOriginalsWithAttribution===1,"read-only erasure diagnostic identifies protected personal and retained shared originals");
const soleBlockers=ok(await db.rpc("inspect_legacy_erasure_blockers",{p_actor:d.id}),"inspect sole-household erasure blockers");
check(soleBlockers.hasKnownBlockers===true&&soleBlockers.soleHouseholdsWithOriginals===1&&soleBlockers.createdHouseholdsWithOriginals===1,"diagnostic identifies sole household foreign-key retention blockers");
check((await bytes(b.client,"receipts",personalPath))?.equals(privateOriginal),"account erasure inspection never removes a file");


async function transition(request,token,signal){
  signal.throwIfAborted();
  const verified=ok(await service.auth.getUser(token),"verify current lifecycle actor").user;
  signal.throwIfAborted();
  if(!verified?.id)return null;
  return ok(await db.rpc("change_document_state",{p_actor:verified.id,p_document:request.id,
    p_household:request.householdId,p_revision:request.revision,p_expected_trash:request.expectedTrash,p_trash:request.trash}),"document lifecycle");
}
async function itemTransition(request,token,signal){
  signal.throwIfAborted();
  const verified=ok(await service.auth.getUser(token),"verify current item lifecycle actor").user;
  signal.throwIfAborted();
  if(!verified?.id)return null;
  return ok(await db.rpc("change_actual_item_state",{p_actor:verified.id,p_item:request.id,
    p_household:request.householdId,p_revision:request.revision,p_expected_trash:request.expectedTrash,p_trash:request.trash}),"item lifecycle");
}
function library(user,householdId,pageSize=30){
  return createActualSchemaLibrary({api,anonKey:config.ANON_KEY,accessToken:user.token,expectedUserId:user.id,householdId,transition,itemTransition,pageSize});
}
const family=library(a,H),member=library(b,H),otherMember=library(c,H),personal=library(b,null),outside=library(d,K);
const familyPage=await family.list(null,sig()),familyDoc=familyPage.entries.find(x=>x.id===dh);
assert.ok(familyDoc);
check(familyDoc.visibleLinks===2&&familyDoc.canTrash&&familyPage.entries.some(x=>x.id===freeStanding&&x.visibleLinks===0),"real-schema library presents linked and independent originals");
check(!familyPage.entries.some(x=>x.id===dp||x.id===dk)&&familyPage.entries.every(x=>x.householdId===H),"actual selected scope excludes personal and other household originals");
check((await personal.list(null,sig())).entries.length===1&&(await outside.list(null,sig())).entries.length===1,"other authorized scopes remain separate");
check((await otherMember.list(null,sig())).entries.find(x=>x.id===dh)?.canTrash===false,"ordinary member sees shared original without manager permission");
check(Object.keys(familyDoc).sort().join(",")==="byteSize,canTrash,householdId,id,mediaType,name,revision,visibleLinks","UI projection excludes original hash and path");
const downloaded=await family.download({id:dh,revision:0},sig());
check(Buffer.from(await downloaded.arrayBuffer()).equals(original)&&downloaded.type==="application/pdf","same UI gateway downloads verified bytes on actual schema");
await assert.rejects(personal.download({id:dh,revision:0},sig()));
check(true,"personal gateway cannot read household original");
await assert.rejects(library(d,H).list(null,sig()));
check(true,"foreign household membership rejected rather than empty success");
const small=library(a,H,1);const first=await small.list(null,sig());assert.ok(first.nextCursor);
const next=await small.list(first.nextCursor,sig());
check(first.entries.length===1&&next.entries.length===1&&first.entries[0].id!==next.entries[0].id&&next.nextCursor===null,"actual-schema independent library paginates without duplicate");
check((await otherMember.trash({id:dh,revision:0,confirmed:true},sig())).status==="denied","current ordinary member cannot trash another owner's original");
const race=await Promise.all([family.trash({id:dh,revision:0,confirmed:true},sig()),member.trash({id:dh,revision:0,confirmed:true},sig())]);
check(race.filter(x=>x.status==="trashed").length===1,"actual-schema lifecycle serializes concurrent requests");
check(!(await family.list(null,sig())).entries.some(x=>x.id===dh)&&await bytes(a.client,"mg-bridge-originals","documents/"+dh)===null,"trashed independent original hidden from active reads");
check((await bytes(service,"mg-bridge-originals","documents/"+dh))?.equals(original),"trash preserves every original byte");
const trashEntry=(await family.listTrash(sig())).entries.find(x=>x.id===dh);
assert.ok(trashEntry);
check(trashEntry.revision===1&&!(await otherMember.listTrash(sig())).entries.some(x=>x.id===dh),"actual trash visible only to managers with revision");
check((await personal.restore(trashEntry,sig())).status==="not_available","scope-bound restore refuses wrong space");
check((await family.restore({...trashEntry,revision:0},sig())).status==="not_available","stale revision refused");
check((await family.restore(trashEntry,sig())).status==="restored","original restored through exact transaction");
const after=(await family.list(null,sig())).entries.find(x=>x.id===dh);
check(after?.revision===2&&after.visibleLinks===2,"restoration revives actual links without changing objects");
check((await rows(a.client,"mg_document_bridge","document_history")).filter(x=>x.document_id===dh).length===2,"trash and restore each journaled exactly once");
check((await family.trash({id:dh,revision:0,confirmed:true},sig())).status==="denied","old confirmation cannot trash restored original");
await assert.rejects(family.download({id:dh,revision:0},sig()));
check(true,"old download revision rejected after lifecycle change");
check((await bytes(a.client,"receipts",oldPath))?.equals(original),"legacy source is not changed by independent trash or restore");
check(ok(await a.client.rpc("get_household_effective_plan",{_household_id:H}),"effective plan after bridge")===beforePlan,"subscription entitlement unaffected by bridge");

// New checked edits on actual public.items. Only a disposable row is
// explicitly marked managed, after testing compatibility of old writers.
const trackedInitial=(await rows(service,"public","items",IH))[0];
assert.ok(trackedInitial);
const oldEdit=ok(await b.client.from("items").update({notes:"Ancienne modification fictive"}).eq("id",IH).select("bridge_edit_revision").single(),"untracked older client write");
check(oldEdit.bridge_edit_revision===trackedInitial.bridge_edit_revision+1,"every legacy update advances the actual item revision before management");
check((await b.client.from("items").update({bridge_managed_edits:true}).eq("id",IH)).error?.code==="42501","client cannot activate managed editing");
check((await b.client.from("items").update({bridge_edit_revision:0}).eq("id",IH)).error?.code==="42501","client cannot forge revision");
const seededRepairId=randomUUID(),unknownRepair={id:"historical-unknown",type:"old-format",evidence:"keep"};
const seededDetails={store:{provider:"Vendeur fictif",contract_file:"contrat-fictif.pdf",historic_note:"keep"},
  purchase_context:{seller:"professionnel"},other:{unknown:"keep"}};
const seeded=ok(await pub("items").update({bridge_managed_edits:true,warranty_details:seededDetails,
  store_warranty_years:3,brand_warranty_years:2,repairs:[{id:seededRepairId,type:"paid",amount:10,historicEvidence:"keep"},unknownRepair]})
  .eq("id",IH).select("*").single(),"explicit local managed fixture");
let editRevision=seeded.bridge_edit_revision;
check(seeded.bridge_managed_edits===true&&editRevision===oldEdit.bridge_edit_revision+1,"trusted fixture activates exact row and new revision");
check((await a.client.from("items").update({warranty_details:{}}).eq("id",IH)).error?.code==="42501","old authenticated JSON writer cannot overwrite managed item");
check((await b.client.from("items").update({store_warranty_years:7}).eq("id",IH)).error?.code==="42501","old scalar editor cannot overwrite managed warranty");
check((await b.client.from("items").update({bridge_managed_edits:false}).eq("id",IH)).error?.code==="42501","old client cannot switch management off");
const edits=(actor,fn,extra,revision=editRevision,scope=H,owner=b.id)=>({
  p_actor:actor,p_item:IH,p_owner:owner,p_household:scope,p_revision:revision,...extra
});
async function checkedEdit(user,fn,extra,revision=editRevision,scope=H,owner=b.id){
  const verified=ok(await service.auth.getUser(user.token),"verify current edit actor").user;
  assert.equal(verified.id,user.id);
  return ok(await db.rpc(fn,edits(verified.id,fn,extra,revision,scope,owner)),"checked actual item edit");
}
const storeTerm={store:{mode:"months",startDate:"2026-01-31",months:3}};
const brandTerm={brand:{mode:"lifetime",startDate:"2026-01-31"}};
const saveTerms="save_actual_commercial_terms",saveMeta="save_actual_warranty_metadata",saveRepair="save_actual_repair";
check((await b.client.schema("mg_document_bridge").rpc(saveTerms,edits(a.id,saveTerms,{p_changes:storeTerm}))).error!==null,"client cannot invoke privileged edit or supply a forged actor");
check(await checkedEdit(c,saveTerms,{p_changes:storeTerm})===null&&await checkedEdit(d,saveTerms,{p_changes:storeTerm})===null,"ordinary other member and foreign account cannot edit managed item");
check(await checkedEdit(b,saveTerms,{p_changes:storeTerm},editRevision,null)===null&&await checkedEdit(a,saveTerms,{p_changes:storeTerm},editRevision,H,a.id)===null,"stale owner or scope expectation refused");
for(const invalid of [{base:{mode:"months",startDate:"2026-01-31",months:6}},{store:{mode:"months",startDate:"2026-02-31",months:3}},{store:{mode:"months",startDate:"9999-12-31",months:1}}]){
  assert.equal(await checkedEdit(b,saveTerms,{p_changes:invalid}),null);
}
check(true,"legal field and malformed or overflowing commercial dates rejected");
const simultaneous=await Promise.all([
  checkedEdit(b,saveTerms,{p_changes:storeTerm},editRevision),
  checkedEdit(a,saveTerms,{p_changes:brandTerm},editRevision)
]);
check(simultaneous.filter(Boolean).length===1,"two genuine household accounts cannot both commit the same item revision");
const firstEdit=simultaneous.find(Boolean);
assert.equal(firstEdit.revision,editRevision+1);
editRevision=firstEdit.revision;
const stale=await checkedEdit(a,saveTerms,{p_changes:brandTerm},editRevision-1);
check(stale===null,"older confirmation rejected even when editing another warranty category");
const remainingTerm=simultaneous[0]?brandTerm:storeTerm;
const afterRefresh=await checkedEdit(a,saveTerms,{p_changes:remainingTerm});
assert.equal(afterRefresh?.revision,editRevision+1);
editRevision=afterRefresh.revision;
const afterTerms=(await rows(service,"public","items",IH))[0];
check(afterTerms.warranty_months===seeded.warranty_months&&afterTerms.store_warranty_years===null&&afterTerms.brand_warranty_years===null&&
  afterTerms.warranty_details.commercial_terms_v1.store.mode==="months"&&afterTerms.warranty_details.commercial_terms_v1.store.months===3&&
  afterTerms.warranty_details.commercial_terms_v1.store.startDate==="2026-01-31"&&afterTerms.warranty_details.commercial_terms_v1.brand.mode==="lifetime",
  "refreshed edit preserves both declared terms and existing legal duration");
check(afterTerms.warranty_details.store.contract_file==="contrat-fictif.pdf"&&afterTerms.warranty_details.store.historic_note==="keep"&&afterTerms.warranty_details.other.unknown==="keep","actual term update preserves contract path and unknown metadata");
check(await checkedEdit(b,saveMeta,{p_section:"store",p_changes:{contract_file:"foreign.pdf"}})===null,"metadata writer cannot replace document reference");
check(await checkedEdit(b,saveMeta,{p_section:"store",p_changes:{start_date:"2026-01-01"}})===null,"legacy start date cannot override declared custom term");
check(await checkedEdit(b,saveMeta,{p_section:"damage_theft_insurance",p_changes:{start_date:"2026-02-01",end_date:"2026-01-01"}})===null,"inverted insurance coverage dates rejected inside transaction");
const meta=await checkedEdit(b,saveMeta,{p_section:"store",p_changes:{provider:"Nouveau vendeur fictif"}});
assert.equal(meta?.revision,editRevision+1);
editRevision=meta.revision;
const insuranceEdit=await checkedEdit(a,saveMeta,{p_section:"damage_theft_insurance",p_changes:{contract_number:"FICTIF",start_date:"2026-01-01",end_date:"2027-01-01"}});
assert.equal(insuranceEdit?.revision,editRevision+1);
editRevision=insuranceEdit.revision;
const changedMeta=(await rows(service,"public","items",IH))[0];
check(changedMeta.warranty_details.store.provider==="Nouveau vendeur fictif"&&changedMeta.warranty_details.store.contract_file==="contrat-fictif.pdf"&&
 changedMeta.warranty_details.store.historic_note==="keep"&&changedMeta.warranty_details.commercial_terms_v1.brand.mode==="lifetime"&&
 changedMeta.warranty_details.damage_theft_insurance.contract_number==="FICTIF","atomic metadata and insurance patches retain all other warranty fields");
const editRepairArgs={p_action:"edit",p_repair_id:seededRepairId,p_repair:{id:seededRepairId,type:"paid",amount:12,returnDate:"2026-01-15"}};
const newRepairId=randomUUID();
const addRepairArgs={p_action:"add",p_repair_id:newRepairId,p_repair:{id:newRepairId,type:"commercial",requestDate:"2026-02-01",returnDate:"2026-02-02"}};
const repairRace=await Promise.all([
  checkedEdit(b,saveRepair,editRepairArgs,editRevision),checkedEdit(a,saveRepair,addRepairArgs,editRevision)
]);
check(repairRace.filter(Boolean).length===1,"concurrent repair edits serialize on actual item revision");
editRevision=repairRace.find(Boolean).revision;
const repairRetry=await checkedEdit(a,saveRepair,repairRace[0]?addRepairArgs:editRepairArgs);
assert.equal(repairRetry?.revision,editRevision+1);
editRevision=repairRetry.revision;
const repaired=(await rows(service,"public","items",IH))[0];
check(repaired.repairs.length===3&&repaired.repairs.find(r=>r.id===seededRepairId).amount===12&&
 repaired.repairs.find(r=>r.id===seededRepairId).historicEvidence==="keep"&&
 repaired.repairs.find(r=>r.id==="historical-unknown").evidence==="keep","repair transaction preserves unknown fields and raw historic entries");
check(await checkedEdit(b,saveRepair,{p_action:"remove",p_repair_id:"historical-unknown",p_repair:null})===null,"unrecognized historical repair cannot be removed by ordinary edit");
check(await checkedEdit(b,saveRepair,{...editRepairArgs,p_repair:{...editRepairArgs.p_repair,amount:-1}})===null,"invalid negative repair amount rejected");
check(await checkedEdit(b,saveRepair,{...addRepairArgs})===null,"same repair id cannot be added twice");
const removeRepair=await checkedEdit(a,saveRepair,{p_action:"remove",p_repair_id:newRepairId,p_repair:null});
assert.equal(removeRepair?.revision,editRevision+1);
editRevision=removeRepair.revision;
const safeHistory=(await rows(a.client,"mg_document_bridge","item_edit_history")).filter(r=>r.item_id===IH);
check(safeHistory.length===7&&safeHistory.every(r=>r.revision>seeded.bridge_edit_revision)&&
 safeHistory.some(r=>r.actor_id===a.id)&&safeHistory.some(r=>r.actor_id===b.id),"one journal entry per confirmed actual item edit");
check(!JSON.stringify(safeHistory).includes("contrat-fictif")&&!JSON.stringify(safeHistory).includes("Nouveau vendeur")&&!JSON.stringify(safeHistory).includes("FICTIF"),"journal does not duplicate private terms or contract data");
check((await rows(d.client,"mg_document_bridge","item_edit_history")).length===0,"other household cannot read item edit history");
check((await b.client.schema("mg_document_bridge").from("item_edit_history").insert({item_id:IH,revision:9999,actor_id:a.id,action:"commercial_terms",changed_keys:["base"]})).error!==null,"clients cannot forge journal events");
check((await rows(service,"public","items",IH))[0].bridge_edit_revision===editRevision,"refused requests do not advance actual revision");

// Object possession is distinct from warranty expiration, SAV and trash.
const beforePossession=(await rows(service,"public","items",IH))[0];
check(beforePossession.bridge_possession==="unspecified","old data never assumes current possession or disposal");
check(await checkedEdit(b,"set_actual_possession",{p_possession:"sold",p_date:"9999-01-01"})===null,"future declared disposal refused");
check(await checkedEdit(b,"set_actual_possession",{p_possession:"sold",p_date:"2026-02-31"})===null,"invalid declared disposal date refused");
check(await checkedEdit(c,"set_actual_possession",{p_possession:"donated",p_date:null})===null,"non-manager cannot declare possession change");
const possession=await checkedEdit(b,"set_actual_possession",{p_possession:"sold",p_date:"2026-01-01"});
assert.equal(possession?.revision,editRevision+1);
editRevision=possession.revision;
const sold=(await rows(service,"public","items",IH))[0];
check(sold.bridge_possession==="sold"&&sold.bridge_possession_date==="2026-01-01"&&sold.return_status===beforePossession.return_status&&sold.price===beforePossession.price&&sold.user_id===beforePossession.user_id&&sold.household_id===H&&JSON.stringify(sold.warranty_details)===JSON.stringify(beforePossession.warranty_details),"possession declaration never transfers rights, changes price, SAV or warranties");
check((await rows(b.client,"mg_document_bridge","active_items",IH))[0]?.bridge_possession==="sold","sold item remains discoverable with original documentation");
check((await b.client.from("items").delete().eq("id",IH)).error?.code==="42501","old client cannot physically delete managed object");
const unlinkedItem=randomUUID();
ok(await pub("items").insert({id:unlinkedItem,user_id:b.id,household_id:null,name:"Fiche personnelle fictive",purchase_date:date}),"unlinked managed fixture");
ok(await pub("items").update({bridge_managed_edits:true}).eq("id",unlinkedItem),"mark unlinked fixture managed");
check((await b.client.from("items").delete().eq("id",unlinkedItem)).error?.code==="42501","even a managed object without documents cannot be physically deleted by old client");
check((await b.client.from("items").update({bridge_possession:"sold"}).eq("id",IP)).error?.code==="42501","old client cannot write lifecycle fields of an unmanaged item");
check((await b.client.storage.from("receipts").upload(IH+"/new-fictif.pdf",original,{contentType:"application/pdf",upsert:false})).error!==null,"legacy upload into a managed folder denied");
await b.client.storage.from("receipts").remove([oldPath]);
check((await bytes(service,"receipts",oldPath))?.equals(original),"legacy client delete cannot remove managed source original");
check((await bytes(b.client,"receipts",oldPath))?.equals(original),"legacy read still available while managed writes are stopped");
check((await b.client.schema("mg_document_bridge").rpc("change_actual_item_state",{p_actor:a.id,p_item:IH,p_household:H,p_revision:editRevision,p_expected_trash:null,p_trash:true})).error!==null,"client cannot invoke privileged object trash");
check((await otherMember.trashItem({id:IH,revision:editRevision,confirmed:true},sig())).status==="denied","ordinary member cannot trash another owner's managed item");
check((await personal.trashItem({id:IH,revision:editRevision,confirmed:true},sig())).status==="denied","wrong selected space cannot trash item");
check((await member.trashItem({id:IH,revision:editRevision,confirmed:false},sig())).status==="denied","object trash requires explicit confirmation");
const itemRace=await Promise.all([
  member.trashItem({id:IH,revision:editRevision,confirmed:true},sig()),
  family.trashItem({id:IH,revision:editRevision,confirmed:true},sig())
]);
check(itemRace.filter(r=>r.status==="trashed").length===1,"two concurrent item removals produce one reversible transition");
const itemTrashReceipt=itemRace.find(r=>r.status==="trashed");
editRevision=itemTrashReceipt.revision;
check((await rows(b.client,"mg_document_bridge","active_items",IH)).length===0,"trashed object hidden from candidate active list");
const itemTrashEntry=(await family.listTrash(sig())).entries.find(r=>r.kind==="item"&&r.id===IH);
assert.ok(itemTrashEntry);
check(itemTrashEntry.revision===editRevision&&itemTrashEntry.trashedAt===itemTrashReceipt.trashedAt,"unified trash lists actual object and exact revision");
check(!(await otherMember.listTrash(sig())).entries.some(r=>r.kind==="item"&&r.id===IH),"trash list hides item from non-managers");
check((await family.list(null,sig())).entries.find(x=>x.id===dh)?.visibleLinks===1,"object trash hides only its active association, not the independent original");
check((await bytes(a.client,"mg-bridge-originals","documents/"+dh))?.equals(original)&&(await bytes(service,"receipts",oldPath))?.equals(original),"object trash retains original and historical receipt bytes");
check(await checkedEdit(b,saveMeta,{p_section:"store",p_changes:{provider:"Interdit en corbeille"}})===null,"trashed item cannot be edited");
check(await link(a,dh,IH,H)===false,"trashed item cannot accept new link");
check((await personal.restore(itemTrashEntry,sig())).status==="not_available","personal trash cannot restore household item");
check((await family.restore({...itemTrashEntry,revision:editRevision-1},sig())).status==="not_available","stale revision cannot restore item");
check((await family.restore({...itemTrashEntry,trashedAt:"2000-01-01T00:00:00Z"},sig())).status==="not_available","wrong original trash timestamp cannot restore item");
const restoredItem=await family.restore(itemTrashEntry,sig());
check(restoredItem.status==="restored"&&restoredItem.revision===editRevision+1,"unified trash restores exact managed item");
editRevision=restoredItem.revision;
const itemAfter=(await rows(service,"public","items",IH))[0];
check(itemAfter.bridge_trashed_at===null&&itemAfter.bridge_possession==="sold"&&JSON.stringify(itemAfter.warranty_details)===JSON.stringify(sold.warranty_details),"restore keeps declared possession and warranty metadata");
check((await family.list(null,sig())).entries.find(x=>x.id===dh)?.visibleLinks===2,"restoring actual item revives original association");
check((await family.trashItem({id:IH,revision:editRevision-2,confirmed:true},sig())).status==="denied","old active revision cannot remove restored item");
check((await rows(a.client,"mg_document_bridge","item_edit_history")).filter(r=>r.item_id===IH).length===10,"one journal event for possession, trash and restoration");

// Actual UI adapter contract: one bound item, account and scope. The service
// callback derives actor from a real JWT and has an explicit operation map.
async function executeManaged(request,token,signal){
  signal.throwIfAborted();
  const verified=ok(await service.auth.getUser(token),"verified managed UI actor").user;
  signal.throwIfAborted();
  if(!verified?.id)return null;
  const args={p_actor:verified.id,p_item:request.itemId,p_owner:request.ownerId,
    p_household:request.householdId,p_revision:request.revision};
  if(request.operation==="terms")return ok(await db.rpc("save_actual_commercial_terms",{...args,p_changes:request.changes}),"managed form terms");
  if(request.operation==="possession")return ok(await db.rpc("set_actual_possession",{...args,p_possession:request.possession,p_date:request.date}),"managed form possession");
  throw Error("Unsupported operation");
}
function managed(user,scope,selected=IH,historyLimit=100){
  return createActualManagedItem({api,anonKey:config.ANON_KEY,accessToken:user.token,expectedUserId:user.id,
    householdId:scope,itemId:selected,execute:executeManaged,library:library(user,scope),historyLimit});
}
const managedMember=managed(b,H),managedCreator=managed(a,H),managedReader=managed(c,H);
const formBaseline=await managedMember.load(sig());
assert.ok(formBaseline);
check(formBaseline.id===IH&&formBaseline.revision===editRevision&&formBaseline.canManage&&formBaseline.possession==="sold","existing managed UI loads exact actual item revision and declared situation");
check((await managedReader.load(sig()))?.canManage===false,"read-only member receives no editor capability");
check(await managed(b,null).load(sig())===null&&await managed(b,H,IP).load(sig())===null,"managed UI cannot substitute another selected item or scope");
await assert.rejects(managed(d,H).load(sig()));
check(true,"foreign membership fails closed before managed item read");
const customFormChange={extension:{mode:"date",startDate:"2026-01-01",endDate:"2027-01-01"}};
const confirmedForm=await saveManagedCommercial(managedMember,formBaseline,customFormChange,sig());
check(confirmedForm.status==="saved"&&confirmedForm.snapshot.revision===editRevision+1,"existing commercial form save contract succeeds against actual SQL transaction");
editRevision=confirmedForm.snapshot.revision;
check((await saveManagedCommercial(managedCreator,formBaseline,{repair:{mode:"unknown"}},sig())).status==="conflict","stale UI form cannot overwrite newer actual item revision");
check(await managedReader.saveTerms({id:IH,revision:editRevision,changes:{repair:{mode:"unknown"}},confirmed:true},sig())===null,"read-only gateway cannot submit edited warranty");
check(await managedMember.saveTerms({id:IH,revision:editRevision,changes:{repair:{mode:"unknown"}},confirmed:false},sig())===null,"managed gateway requires confirmation");
check(await managedMember.saveTerms({id:IB,revision:editRevision,changes:{repair:{mode:"unknown"}},confirmed:true},sig())===null,"managed gateway rejects unrelated item ID");
const possessionForm=await managedCreator.savePossession({id:IH,revision:editRevision,possession:"donated",date:null,confirmed:true},sig());
check(possessionForm?.revision===editRevision+1&&possessionForm.possession==="donated"&&possessionForm.warranty_months===seeded.warranty_months,"managed possession form receives exact readback without rewriting legal warranty");
editRevision=possessionForm.revision;
const managedHistory=await managedMember.history.list(IH,sig());
const projected=projectHistoryPage(managedHistory.rows,IH,managedHistory.complete);
check(projected.complete&&projected.events.length===12&&projected.events[0].changes[0].label==="Situation du bien modifiée","existing history panel contract reads actual minimal journal");
check(projected.events[1].changes[0].label==="Garantie d’extension modifiée"&&projected.events[1].changes[0].before===undefined&&projected.events[1].changes[0].after===undefined,"actual history never invents missing before-after values");
check(!JSON.stringify(projected).includes("contrat-fictif")&&!JSON.stringify(projected).includes("Nouveau vendeur"),"managed journal display excludes contract text");
const partialHistory=await managed(b,H,IH,1).history.list(IH,sig());
check(!partialHistory.complete&&partialHistory.rows.length===1,"managed history reports bounded partial page");
await assert.rejects(managedMember.history.list(IB,sig()));
check(true,"managed history gateway cannot query another item ID");
const panelTrash=await managedMember.trash({id:IH,revision:editRevision,confirmed:true},sig());
check(panelTrash?.status==="trashed"&&panelTrash.revision===editRevision+1,"managed UI uses reversible actual item trash");
editRevision=panelTrash.revision;
check(await managedMember.load(sig())===null,"managed editor is unavailable while item is in trash");
const trashFromPanel=(await managedMember.trashGateway.list(sig())).entries.find(e=>e.id===IH&&e.kind==="item");
assert.ok(trashFromPanel);
const panelRestore=await managedMember.trashGateway.restore(trashFromPanel,sig());
check(panelRestore.status==="restored"&&panelRestore.revision===editRevision+1,"existing unified trash panel restores the same actual item");
editRevision=panelRestore.revision;
check((await managedMember.load(sig()))?.possession==="donated"&&(await managedMember.load(sig()))?.revision===editRevision,"restored UI preserves declared situation and revision");
check((await bytes(service,"receipts",oldPath))?.equals(original)&&(await bytes(service,"mg-bridge-originals","documents/"+dh))?.equals(original),"managed UI save and trash retain both original copies");



ok(await pub("household_members").delete().eq("household_id",H).eq("user_id",b.id),"revoke original uploader membership");
check((await rows(b.client,"public","items",IH)).length===0&&await bytes(b.client,"receipts",oldPath)===null,"legacy item and receipt access lost after membership revocation");
await assert.rejects(member.list(null,sig()));
await assert.rejects(member.download({id:dh,revision:2},sig()));
check(await bytes(b.client,"mg-bridge-originals","documents/"+dh)===null,"new independent original equally protected after owner leaves household");
check((await personal.list(null,sig())).entries.some(x=>x.id===dp),"former member retains own personal independent original");
check((await family.list(null,sig())).entries.some(x=>x.id===dh),"current household retains original uploaded by departed member");
check(await link(b,dh,IH,H)===false,"revoked uploader cannot create link using old session");
check(await checkedEdit(b,saveMeta,{p_section:"store",p_changes:{provider:"Interdit"}})===null,"revoked uploader cannot commit a previously opened managed edit");
check((await rows(b.client,"mg_document_bridge","item_edit_history")).length===0,"revoked uploader loses access to item edit journal");
await assert.rejects(member.trashItem({id:IH,revision:editRevision,confirmed:true},sig()));
check(true,"revoked member cannot remove previously visible object");
await assert.rejects(managedMember.load(sig()));
await assert.rejects(managedMember.history.list(IH,sig()));
check(true,"managed item and history UI adapter deny previously authorized revoked user");
ok(await pub("household_members").delete().eq("household_id",H).eq("user_id",a.id),"revoke original household creator membership");
await assert.rejects(family.list(null,sig()));
check(await bytes(a.client,"mg-bridge-originals","documents/"+freeStanding)===null,"creator status cannot bypass revoked membership");
check((await otherMember.list(null,sig())).entries.some(x=>x.id===dh),"remaining authorized member still reads original");
check((await rows(service,"mg_document_bridge","documents")).length===4,"all verified independent originals retained");
for(const [id,expected] of [[dh,original],[dp,privateOriginal],[dk,otherOriginal],[freeStanding,original]]){
  assert.ok((await bytes(service,"mg-bridge-originals","documents/"+id))?.equals(expected));
}
check((await bytes(service,"receipts",oldPath))?.equals(original)&&(await bytes(service,"receipts",personalPath))?.equals(privateOriginal),"all independent originals and both legacy sources byte-identical after scenarios");

// Disposable synthetic personal-document erasure only. The original shared
// fixtures above are retained. The actual account endpoint is never called.
const erasure=createLocalPersonalErasure({api,service});
const e=await account(),f=await account();
const personalItem=randomUUID(),otherItem=randomUUID();
ok(await pub("items").insert([
 {id:personalItem,user_id:e.id,household_id:null,name:"Dossier personnel fictif",purchase_date:date},
 {id:otherItem,user_id:f.id,household_id:null,name:"Autre dossier fictif",purchase_date:date}
]),"private erasure fixtures");
const privatePath=personalItem+"/facture-a-effacer.pdf",foreignPath=otherItem+"/facture-a-conserver.pdf";
ok(await e.client.storage.from("receipts").upload(privatePath,privateOriginal,{contentType:"application/pdf",upsert:false}),"personal legacy file");
ok(await f.client.storage.from("receipts").upload(foreignPath,otherOriginal,{contentType:"application/pdf",upsert:false}),"foreign legacy file");
const privateDoc=await register(e,null,privateOriginal,"facture-a-effacer.pdf");
const privateDoc2=await register(e,null,original,"original-sans-objet.pdf");
const keepDoc=await register(f,null,otherOriginal,"autre-original.pdf");
check(await link(e,privateDoc,personalItem,null)===true,"personal erasure fixture has verified original link");
ok(await pub("items").update({bridge_managed_edits:true}).eq("id",personalItem),"managed personal erasure fixture");
const request={jobId:randomUUID(),confirmation:"SUPPRIMER"};
check((await erasure.run({...request,confirmation:"NON"},e.token,sig())).status==="denied","personal erasure requires explicit confirmation");
check((await e.client.schema("mg_document_bridge").rpc("prepare_personal_erasure",{p_actor:e.id,p_job:request.jobId})).error!==null,"client cannot invoke privileged preparation");
check((await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},c.token,sig())).status==="denied","shared household cannot enter personal-only erasure");
check((await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},b.token,sig())).status==="denied","former shared attribution cannot enter personal-only erasure");
check((await bytes(service,"receipts",oldPath))?.equals(original),"shared rejection leaves original bytes untouched");
const prepared=await erasure.run({...request,prepareOnly:true},e.token,sig());
check(prepared.status==="prepared"&&prepared.files===3&&prepared.items===1&&prepared.documents===2,"frozen inventory covers legacy and linked/unlinked independent originals");
check((await bytes(service,"receipts",privatePath))?.equals(privateOriginal)&&
 (await bytes(service,"mg-bridge-originals","documents/"+privateDoc))?.equals(privateOriginal),"preparation does not remove a single original");
check((await rows(e.client,"public","items",personalItem)).length===0&&await bytes(e.client,"receipts",privatePath)===null&&
 await bytes(e.client,"mg-bridge-originals","documents/"+privateDoc)===null,"held account cannot read frozen originals even with old JWT");
check((await e.client.from("items").insert({user_id:e.id,name:"Tentative fictive",purchase_date:date})).error!==null,"held account cannot add an item");
check((await e.client.rpc("create_household",{_name:"Foyer interdit"})).error!==null,"held account cannot create a household through old RPC");
check((await e.client.storage.from("receipts").upload(personalItem+"/nouveau.pdf",original,{contentType:"application/pdf",upsert:false})).error!==null,"held account cannot upload to legacy bucket");
check((await pub("items").delete().eq("id",personalItem)).error?.code==="42501","old privileged item deletion is refused before verified storage cleanup");
check((await db.from("documents").delete().eq("id",privateDoc)).error?.code==="42501","old privileged original metadata deletion is refused");
check((await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},e.token,sig())).status==="denied","another request cannot replace frozen erasure job");
check((await e.client.schema("mg_document_bridge").from("personal_erasure_jobs").select("*")).error!==null,"private manifest not exposed to browser");
const premature=ok(await db.rpc("finish_personal_erasure",{p_actor:e.id,p_job:request.jobId}),"premature finish");
check(premature===null,"relational cleanup cannot precede verified file removal");
const interrupted=await erasure.run({...request,interruptAfterOne:true},e.token,sig());
check(interrupted.status==="interrupted","interruption simulated after one exact file removal");
const intermediate=ok(await db.from("personal_erasure_jobs").select("phase,files").eq("id",request.jobId).single(),"private frozen job");
check(intermediate.phase==="removing"&&intermediate.files.length===3&&intermediate.files.every(x=>/^[a-f0-9]{64}$/.test(x.verifiedHash)),"all fingerprints sealed before first removal");
check((await rows(service,"public","items",personalItem)).length===1&&(await rows(service,"mg_document_bridge","documents",privateDoc)).length===1,"interruption retains relational metadata until all files confirmed absent");
const remaining=ok(await db.rpc("remaining_personal_erasure",{p_actor:e.id,p_job:request.jobId}),"remaining frozen files");
check(remaining.length===2,"resume can distinguish already removed file from remaining originals");
check(ok(await db.rpc("finish_personal_erasure",{p_actor:e.id,p_job:request.jobId}),"interrupted finish")===null,"incomplete storage phase cannot finalize metadata");
const done=await erasure.run(request,e.token,sig());
check(done.status==="documents_erased"&&done.files===3&&done.items===1&&done.documents===2,"same confirmed job resumes and completes personal document cleanup");
check((await rows(service,"public","items",personalItem)).length===0&&(await rows(service,"mg_document_bridge","documents",privateDoc)).length===0&&
 (await rows(service,"mg_document_bridge","documents",privateDoc2)).length===0,"exact personal item and independent records removed only after storage verification");
check(await bytes(service,"receipts",privatePath)===null&&await bytes(service,"mg-bridge-originals","documents/"+privateDoc)===null&&
 await bytes(service,"mg-bridge-originals","documents/"+privateDoc2)===null,"all approved personal fixture bytes absent");
check(!(await rows(service,"mg_document_bridge","links")).some(l=>l.item_id===personalItem||l.document_id===privateDoc),"only related link removed");
const finalJob=ok(await db.from("personal_erasure_jobs").select("*").eq("id",request.jobId).single(),"minimal completion receipt");
check(finalJob.phase==="documents_erased"&&finalJob.files.length===0&&finalJob.item_ids.length===0&&finalJob.document_ids.length===0,"completion receipt no longer stores file paths, hashes or item identifiers");
check((await erasure.run(request,e.token,sig())).status==="documents_erased","completed job is idempotent and does not erase again");
check((await service.auth.admin.getUserById(e.id)).data.user?.id===e.id,"document-phase success does not claim deletion of Auth account");
check((await bytes(f.client,"receipts",foreignPath))?.equals(otherOriginal)&&
 (await bytes(f.client,"mg-bridge-originals","documents/"+keepDoc))?.equals(otherOriginal),"unrelated personal account keeps exact original bytes");
check((await bytes(service,"receipts",oldPath))?.equals(original)&&
 (await bytes(service,"mg-bridge-originals","documents/"+dh))?.equals(original),"shared household original and legacy source preserved");


// Shared-account review. No erasure or role transfer in this section.
// Existing fixtures include a former creator, a former uploader, one
// remaining member and a sole-member household. Preserve all originals.
const accountReview=createLocalAccountErasureReview({api,service});
check((await b.client.schema("mg_document_bridge").rpc("review_account_erasure",{p_actor:a.id,p_verified_email:a.email})).error!==null,"account review cannot be invoked by client for another identity");
const former=await accountReview(b.token,sig());
check(former.current_shared===0&&former.current_sole===0&&former.nonmember_with_members===1&&former.attributed_shared_items===1&&former.attributed_shared_documents===1&&former.requiresSharedReview,"departed member still has shared item and document attribution");
check(former.related_households===1&&former.invitations>=1&&former.requiresInvitationReview,"unaccepted invitation counted separately, not as past household membership");
check(former.personal_items>=2&&former.personal_documents===1&&former.external_item_history>0&&former.external_document_history>=0,"review separates retained personal inventory and shared edit history");
const creatorReview=await accountReview(a.token,sig());
check(creatorReview.created_households===1&&creatorReview.nonmember_with_members===1&&creatorReview.requiresSharedReview,"former creator dependency remains even without membership");
const remainingReview=await accountReview(c.token,sig());
check(remainingReview.current_sole===1&&remainingReview.all_shared_documents===2&&remainingReview.all_shared_items===2&&remainingReview.attributed_shared_documents===0,"sole remaining member review includes originals and objects attributed to departed members");
check(remainingReview.personalDocumentPhaseCandidate===false&&remainingReview.canEraseAccount===false,"sole household is not automatically equivalent to a personal account");
const personalReview=await accountReview(f.token,sig());
check(personalReview.personal_items===1&&personalReview.personal_documents===1&&personalReview.actor_personal_files===1&&personalReview.personalDocumentPhaseCandidate&&!personalReview.canEraseAccount,"personal document eligibility is never whole-account authorization");
const g=await account(),h=await account();
const reviewHouse=randomUUID(),reviewSharedItem=randomUUID(),reviewPersonalItem=randomUUID();
ok(await pub("households").insert({id:reviewHouse,name:"Foyer revue fictif",created_by:g.id}),"shared review household");
ok(await pub("household_members").insert([{household_id:reviewHouse,user_id:g.id},{household_id:reviewHouse,user_id:h.id}]),"shared review members");
ok(await pub("items").insert([
 {id:reviewSharedItem,user_id:h.id,household_id:reviewHouse,name:"Objet d'un autre membre",purchase_date:date},
 {id:reviewPersonalItem,user_id:g.id,household_id:null,name:"Objet privé du créateur",purchase_date:date}
]),"shared review mixed scopes");
const sharedByOther=await register(h,reviewHouse,otherOriginal,"autre-membre.pdf");
assert.equal(await link(h,sharedByOther,reviewSharedItem,reviewHouse),true);
const uploaderPath=reviewSharedItem+"/fichier-ajoute-par-createur.pdf";
ok(await g.client.storage.from("receipts").upload(uploaderPath,original,{contentType:"application/pdf",upsert:false}),"creator-uploaded shared source");
const invitationReviewId=randomUUID();
ok(await pub("household_invitations").insert({id:invitationReviewId,household_id:reviewHouse,email:g.email,invited_by:h.id}),"fixture invitation dependency");
ok(await pub("support_requests").insert({name:"Fictif",email:g.email,category:"test",subject:"Fictif",message:"FICTIF PRIVATE TEXT",user_id:g.id}),"fixture support dependency");
// Non-active local checkout row: count dependencies, never mutate an
// entitlement or treat a database record as a cancellation of a store plan.
ok(await pub("store_checkout_reservations").insert({household_id:reviewHouse,purchaser_id:g.id,store:"apple",product:"solo.monthly",reservation_id:randomUUID(),opened_at:"2019-12-29T00:00:00Z",reserved_until:"2020-01-01T00:00:00Z"}),"fixture checkout dependency");
const sharedReview=await accountReview(g.token,sig());
check(sharedReview.current_shared===1&&sharedReview.created_households===1&&sharedReview.personal_items===1&&sharedReview.attributed_shared_items===0&&sharedReview.all_shared_items===1,"current creator review preserves other member item and separate private item");
check(sharedReview.actor_shared_files===1&&sharedReview.all_shared_documents===1&&sharedReview.attributed_shared_documents===0,"shared source uploader dependency counted even when document and item belong to another member");
check(sharedReview.checkout_rows===1&&sharedReview.requiresStoreReview&&sharedReview.invitations===1&&sharedReview.support_requests===1,"store reservation, invitation and support data discovered separately");
check(sharedReview.requiresSharedReview&&!sharedReview.personalDocumentPhaseCandidate&&!sharedReview.canEraseAccount,"mixed account cannot enter automatic personal-only path");
check(!JSON.stringify(sharedReview).includes(reviewHouse)&&!JSON.stringify(sharedReview).includes(g.email)&&!JSON.stringify(sharedReview).includes("FICTIF PRIVATE TEXT")&&!JSON.stringify(sharedReview).includes(uploaderPath),"review response contains counts not household IDs, paths, email or support text");
const retained=await accountReview(h.token,sig());
check(retained.current_shared===1&&retained.attributed_shared_items===1&&retained.attributed_shared_documents===1&&retained.actor_shared_files===0,"another member's report derives only their own attribution");
check((await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},g.token,sig())).status==="denied","mixed account remains unchanged by personal erasure worker");
check((await bytes(h.client,"receipts",uploaderPath))?.equals(original)&&
 (await bytes(h.client,"mg-bridge-originals","documents/"+sharedByOther))?.equals(otherOriginal),"read-only review and refused erasure retain current shared originals");
const invitedOnly=await account();
ok(await pub("household_invitations").insert({household_id:reviewHouse,email:invitedOnly.email,invited_by:h.id}),"unaccepted external invitation fixture");
const inviteOnlyReview=await accountReview(invitedOnly.token,sig());
check(inviteOnlyReview.related_households===0&&inviteOnlyReview.all_shared_items===0&&inviteOnlyReview.all_shared_documents===0&&
 inviteOnlyReview.invitations===1&&inviteOnlyReview.requiresInvitationReview&&!inviteOnlyReview.personalDocumentPhaseCandidate,
 "invitation alone never exposes another household inventory or proves prior membership");

// Actor-owned orphan must never disappear into the personal scope inventory.
const orphanActor=await account(),orphanItem=randomUUID(),validItem=randomUUID();
ok(await pub("items").insert([{id:orphanItem,user_id:orphanActor.id,name:"Source fictive",purchase_date:date},{id:validItem,user_id:orphanActor.id,name:"Objet restant",purchase_date:date}]),"orphan review fixtures");
const orphanPath=orphanItem+"/orphelin.pdf";
ok(await orphanActor.client.storage.from("receipts").upload(orphanPath,privateOriginal,{contentType:"application/pdf",upsert:false}),"synthetic orphan original");
ok(await pub("items").delete().eq("id",orphanItem),"remove synthetic untracked source metadata only");
const orphanReview=await accountReview(orphanActor.token,sig());
check(orphanReview.actor_unresolved_files===1&&orphanReview.requiresInventoryReview&&!orphanReview.personalDocumentPhaseCandidate,"actor-owned orphan cannot be guessed into another private item");
check((await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},orphanActor.token,sig())).status==="denied","unknown source provenance blocks actual erasure preparation");
check((await bytes(service,"receipts",orphanPath))?.equals(privateOriginal)&&
 (await rows(orphanActor.client,"public","items",validItem)).length===1,"refused review has not frozen or deleted account data");
check((await bytes(service,"receipts",oldPath))?.equals(original)&&
 (await bytes(service,"mg-bridge-originals","documents/"+dh))?.equals(original),"all prior shared originals preserved after account dependency reviews");


// Voluntary departure with no unresolved shared attribution. A mixed
// account can explicitly leave, then start the already tested personal
// document phase. The household and all common originals are preserved.
const departure=createLocalSimpleDeparture({api,service});
const simpleMember=await account(),houseCreator=await account();
const exitHouse=randomUUID(),exitCommonItem=randomUUID(),exitPersonalItem=randomUUID();
ok(await pub("households").insert({id:exitHouse,name:"Foyer départ fictif",created_by:houseCreator.id}),"departure household fixture");
ok(await pub("household_members").insert([{household_id:exitHouse,user_id:houseCreator.id},{household_id:exitHouse,user_id:simpleMember.id}]),"departure members");
ok(await pub("items").insert([
 {id:exitCommonItem,user_id:houseCreator.id,household_id:exitHouse,name:"Objet commun fictif",purchase_date:date},
 {id:exitPersonalItem,user_id:simpleMember.id,household_id:null,name:"Objet personnel fictif",purchase_date:date}
]),"departure items");
const exitCommonDoc=await register(houseCreator,exitHouse,otherOriginal,"commun.pdf");
const exitPersonalDoc=await register(simpleMember,null,privateOriginal,"prive.pdf");
assert.equal(await link(houseCreator,exitCommonDoc,exitCommonItem,exitHouse),true);
assert.equal(await link(simpleMember,exitPersonalDoc,exitPersonalItem,null),true);
const exitSharedPath=exitCommonItem+"/commun.pdf",exitPersonalPath=exitPersonalItem+"/prive.pdf";
ok(await houseCreator.client.storage.from("receipts").upload(exitSharedPath,otherOriginal,{contentType:"application/pdf",upsert:false}),"departure shared legacy file");
ok(await simpleMember.client.storage.from("receipts").upload(exitPersonalPath,privateOriginal,{contentType:"application/pdf",upsert:false}),"departure personal legacy file");
const exitBefore=await accountReview(simpleMember.token,sig());
check(exitBefore.current_shared===1&&exitBefore.all_shared_documents===1&&exitBefore.attributed_shared_documents===0&&
 exitBefore.personal_documents===1&&!exitBefore.personalDocumentPhaseCandidate,"mixed simple member identified without assuming ownership of common documents");
check((await simpleMember.client.schema("mg_document_bridge").rpc("leave_simple_shared_household",
 {p_actor:houseCreator.id,p_verified_email:houseCreator.email,p_household:exitHouse})).error!==null,"ordinary client cannot forge privileged departure");
check((await departure({householdId:exitHouse,confirmation:"SUPPRIMER"},simpleMember.token,sig())).status==="denied","account deletion confirmation does not imply membership departure");
check((await departure({householdId:reviewHouse,confirmation:"QUITTER"},simpleMember.token,sig())).status==="denied","wrong household cannot be selected");
check((await departure({householdId:exitHouse,confirmation:"QUITTER"},houseCreator.token,sig())).status==="denied","creator cannot leave through simple departure");
check((await departure({householdId:reviewHouse,confirmation:"QUITTER"},h.token,sig())).status==="denied","attributed common records prevent simple departure");
check((await departure({householdId:reviewHouse,confirmation:"QUITTER"},g.token,sig())).status==="denied","creator and checkout dependencies prevent simple departure");
check((await departure({householdId:H,confirmation:"QUITTER"},c.token,sig())).status==="denied","last remaining member with former creator cannot leave through simple departure");
const exitResult=await departure({householdId:exitHouse,confirmation:"QUITTER"},simpleMember.token,sig());
check(exitResult.status==="left"&&exitResult.accountDeleted===false,"explicit simple member departure confirmed");
check((await rows(service,"public","households",exitHouse))[0]?.created_by===houseCreator.id&&
 ok(await pub("household_members").select("user_id").eq("household_id",exitHouse),"remaining members").length===1,"departure preserves creator and remaining membership");
check((await rows(simpleMember.client,"public","items",exitCommonItem)).length===0&&
 await bytes(simpleMember.client,"receipts",exitSharedPath)===null&&
 await bytes(simpleMember.client,"mg-bridge-originals","documents/"+exitCommonDoc)===null,"departing JWT immediately loses shared data access");
check((await rows(simpleMember.client,"public","items",exitPersonalItem)).length===1&&
 (await bytes(simpleMember.client,"receipts",exitPersonalPath))?.equals(privateOriginal),"departure does not erase personal data");
check((await bytes(houseCreator.client,"receipts",exitSharedPath))?.equals(otherOriginal)&&
 (await bytes(houseCreator.client,"mg-bridge-originals","documents/"+exitCommonDoc))?.equals(otherOriginal),"remaining member retains exact common original and legacy bytes");
check((await departure({householdId:exitHouse,confirmation:"QUITTER"},simpleMember.token,sig())).status==="denied","old departure cannot run again or erase account");
const exitAfter=await accountReview(simpleMember.token,sig());
check(exitAfter.related_households===0&&exitAfter.personalDocumentPhaseCandidate&&!exitAfter.canEraseAccount,"fresh review permits personal document phase only after confirmed departure");
const exitErase=await erasure.run({jobId:randomUUID(),confirmation:"SUPPRIMER"},simpleMember.token,sig());
check(exitErase.status==="documents_erased"&&exitErase.items===1&&exitErase.documents===1&&exitErase.files===2,"separate confirmation erases only former member private document phase");
check((await rows(service,"public","items",exitPersonalItem)).length===0&&await bytes(service,"receipts",exitPersonalPath)===null&&
 await bytes(service,"mg-bridge-originals","documents/"+exitPersonalDoc)===null,"personal item and approved private files absent");
check((await rows(service,"public","items",exitCommonItem)).length===1&&
 (await bytes(houseCreator.client,"receipts",exitSharedPath))?.equals(otherOriginal)&&
 (await bytes(houseCreator.client,"mg-bridge-originals","documents/"+exitCommonDoc))?.equals(otherOriginal),
 "mixed account document erasure preserves other member item and every shared byte");
check((await service.auth.admin.getUserById(simpleMember.id)).data.user?.id===simpleMember.id,"departure and document cleanup do not claim whole account erased");


// Two distinct members explicitly agree on administrative attribution.
// Fixture family plan is seeded locally; no store entitlement or plan
// modification is performed by the handoff itself.
const handoff=createLocalSharedHandoff({api,service});
const sourceMember=await account(),recipientMember=await account(),outsiderMember=await account();
const handHouse=randomUUID(),handItem=randomUUID(),handPersonal=randomUUID();
ok(await pub("households").insert({id:handHouse,name:"Foyer transmission fictif",created_by:recipientMember.id,plan:"famille"}),"local family fixture");
ok(await pub("household_members").insert([{household_id:handHouse,user_id:sourceMember.id},{household_id:handHouse,user_id:recipientMember.id}]),"handoff members");
ok(await pub("items").insert([
 {id:handItem,user_id:sourceMember.id,household_id:handHouse,name:"Objet commun fictif",purchase_date:date},
 {id:handPersonal,user_id:sourceMember.id,household_id:null,name:"Objet privé non transférable",purchase_date:date}
]),"handoff items");
const handDocument=await register(sourceMember,handHouse,original,"commun.pdf");
const handPrivate=await register(sourceMember,null,privateOriginal,"prive.pdf");
assert.equal(await link(sourceMember,handDocument,handItem,handHouse),true);
assert.equal(await link(sourceMember,handPrivate,handPersonal,null),true);
const handPath=handItem+"/ancien-commun.pdf";
ok(await recipientMember.client.storage.from("receipts").upload(handPath,otherOriginal,{contentType:"application/pdf",upsert:false}),"shared legacy fixture owned by remaining member");
const handBefore=ok(await pub("items").update({bridge_managed_edits:true}).eq("id",handItem).select("*").single(),"managed handoff fixture");
const initialDoc=(await rows(service,"mg_document_bridge","documents",handDocument))[0];
const requestHand={requestId:randomUUID(),householdId:handHouse,recipientId:recipientMember.id,confirmation:"CONFIER"};
check((await handoff.prepare({...requestHand,confirmation:"SUPPRIMER"},sourceMember.token,sig())).status==="denied","erasure confirmation cannot authorize attribution");
check((await handoff.prepare({...requestHand,recipientId:outsiderMember.id},sourceMember.token,sig())).status==="denied","recipient outside household refused");
check((await sourceMember.client.schema("mg_document_bridge").rpc("prepare_shared_handoff",{p_actor:sourceMember.id,p_recipient:recipientMember.id,p_household:handHouse,p_request:requestHand.requestId})).error!==null,"client cannot invoke privileged handoff directly");
const pendingHand=await handoff.prepare(requestHand,sourceMember.token,sig());
check(pendingHand.status==="pending"&&pendingHand.items===1&&pendingHand.documents===1&&!pendingHand.accountDeleted,"exact shared inventory excludes personal item and original");
check((await handoff.inspect(requestHand.requestId,recipientMember.token,sig())).status==="pending","chosen current recipient can review the pending request");
check((await handoff.inspect(requestHand.requestId,outsiderMember.token,sig())).status==="denied","unrelated account cannot see handoff inventory");
check((await handoff.accept({requestId:requestHand.requestId,confirmation:"ACCEPTER"},sourceMember.token,sig())).status==="denied","sender cannot accept on recipient's behalf");
check((await handoff.accept({requestId:requestHand.requestId,confirmation:"CONFIER"},recipientMember.token,sig())).status==="denied","separate explicit recipient confirmation required");
check((await rows(service,"public","items",handItem))[0].user_id===sourceMember.id,"pending confirmation changes no attribution");
check(await handoff.cancel(requestHand.requestId,sourceMember.token,sig())===true,"sender may cancel a pending request");
check((await handoff.accept({requestId:requestHand.requestId,confirmation:"ACCEPTER"},recipientMember.token,sig())).status==="denied","cancelled request cannot transfer anything");
const staleHand={...requestHand,requestId:randomUUID()};
assert.equal((await handoff.prepare(staleHand,sourceMember.token,sig())).status,"pending");
ok(await pub("items").update({notes:"Modification fictive après proposition"}).eq("id",handItem),"concurrent item change");
check((await handoff.accept({requestId:staleHand.requestId,confirmation:"ACCEPTER"},recipientMember.token,sig())).status==="denied","changed item revision invalidates original consent");
const acceptedRequest={...requestHand,requestId:randomUUID()};
assert.equal((await handoff.prepare(acceptedRequest,sourceMember.token,sig())).status,"pending");
const beforeAccept=(await rows(service,"public","items",handItem))[0];
const handReceipt=await handoff.accept({requestId:acceptedRequest.requestId,confirmation:"ACCEPTER"},recipientMember.token,sig());
check(handReceipt.status==="accepted"&&handReceipt.items===1&&handReceipt.documents===1&&handReceipt.accountDeleted===false,"two-party consent confirms exact administrative reassignment");
const afterHand=(await rows(service,"public","items",handItem))[0];
const afterDoc=(await rows(service,"mg_document_bridge","documents",handDocument))[0];
check(afterHand.user_id===recipientMember.id&&afterHand.household_id===handHouse&&afterHand.bridge_edit_revision===beforeAccept.bridge_edit_revision+1&&
 afterHand.warranty_months===handBefore.warranty_months&&afterDoc.owner_id===recipientMember.id&&afterDoc.household_id===handHouse&&afterDoc.lifecycle_revision===initialDoc.lifecycle_revision+1&&afterDoc.sha256===initialDoc.sha256,"shared records retain scope, data and fingerprints with new revisions");
check((await rows(service,"public","items",handPersonal))[0].user_id===sourceMember.id&&
 (await rows(service,"mg_document_bridge","documents",handPrivate))[0].owner_id===sourceMember.id,"personal item and independent original never reassigned");
check((await bytes(recipientMember.client,"receipts",handPath))?.equals(otherOriginal)&&
 (await bytes(recipientMember.client,"mg-bridge-originals","documents/"+handDocument))?.equals(original)&&
 (await bytes(sourceMember.client,"mg-bridge-originals","documents/"+handPrivate))?.equals(privateOriginal),"handoff moves no bytes and preserves private and common originals");
check((await rows(service,"public","households",handHouse))[0].plan==="famille"&&
 (await rows(service,"public","households",handHouse))[0].created_by===recipientMember.id,"existing plan and creator untouched");
check((await handoff.accept({requestId:acceptedRequest.requestId,confirmation:"ACCEPTER"},recipientMember.token,sig())).status==="denied","accepted handoff cannot replay");
const postHand=await accountReview(sourceMember.token,sig());
check(postHand.attributed_shared_items===0&&postHand.attributed_shared_documents===0&&postHand.personal_documents===1&&!postHand.canEraseAccount,"review separates administrative reassignment from account erasure");
check((await departure({householdId:handHouse,confirmation:"QUITTER"},sourceMember.token,sig())).status==="left","resolved simple attribution permits a separately confirmed departure");
check((await bytes(recipientMember.client,"mg-bridge-originals","documents/"+handDocument))?.equals(original)&&
 await bytes(sourceMember.client,"mg-bridge-originals","documents/"+handDocument)===null,"remaining member retains original after sender leaves");
check((await accountReview(sourceMember.token,sig())).personalDocumentPhaseCandidate,"fresh personal document review after separate departure");

console.log("BRIDGE TOTAL: "+count+" real legacy-schema Auth/Storage checks passed, synthetic files only");
