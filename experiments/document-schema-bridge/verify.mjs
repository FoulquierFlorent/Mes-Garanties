// LOCAL ONLY. Actual checked-in application migrations, synthetic users/files.
import {readFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {PDFDocument} from "pdf-lib";
import {createActualSchemaLibrary} from "./gateway.mjs";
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
function library(user,householdId,pageSize=30){
  return createActualSchemaLibrary({api,anonKey:config.ANON_KEY,accessToken:user.token,expectedUserId:user.id,householdId,transition,pageSize});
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
ok(await pub("household_members").delete().eq("household_id",H).eq("user_id",b.id),"revoke original uploader membership");
check((await rows(b.client,"public","items",IH)).length===0&&await bytes(b.client,"receipts",oldPath)===null,"legacy item and receipt access lost after membership revocation");
await assert.rejects(member.list(null,sig()));
await assert.rejects(member.download({id:dh,revision:2},sig()));
check(await bytes(b.client,"mg-bridge-originals","documents/"+dh)===null,"new independent original equally protected after owner leaves household");
check((await personal.list(null,sig())).entries.some(x=>x.id===dp),"former member retains own personal independent original");
check((await family.list(null,sig())).entries.some(x=>x.id===dh),"current household retains original uploaded by departed member");
check(await link(b,dh,IH,H)===false,"revoked uploader cannot create link using old session");
ok(await pub("household_members").delete().eq("household_id",H).eq("user_id",a.id),"revoke original household creator membership");
await assert.rejects(family.list(null,sig()));
check(await bytes(a.client,"mg-bridge-originals","documents/"+freeStanding)===null,"creator status cannot bypass revoked membership");
check((await otherMember.list(null,sig())).entries.some(x=>x.id===dh),"remaining authorized member still reads original");
check((await rows(service,"mg_document_bridge","documents")).length===4,"all verified independent originals retained");
for(const [id,expected] of [[dh,original],[dp,privateOriginal],[dk,otherOriginal],[freeStanding,original]]){
  assert.ok((await bytes(service,"mg-bridge-originals","documents/"+id))?.equals(expected));
}
check((await bytes(service,"receipts",oldPath))?.equals(original)&&(await bytes(service,"receipts",personalPath))?.equals(privateOriginal),"all independent originals and both legacy sources byte-identical after scenarios");
console.log("BRIDGE TOTAL: "+count+" real legacy-schema Auth/Storage checks passed, synthetic files only");
