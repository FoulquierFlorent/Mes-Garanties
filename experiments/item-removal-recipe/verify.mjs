// Final Lot A acceptance test. Real Auth/PostgREST/Storage on a disposable runner.
// Never call the hosted test project or preproduction; no external credentials.
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { requestItemRemoval, isItemRemoved } from "../../src/lib/item-removal.ts";
if(process.env.GITHUB_ACTIONS!=="true" || process.env.MG_LOCAL_ITEM_REMOVAL!=="1" || !process.env.REMOVAL_STATUS_PATH) throw Error("Disposable runner only");
const config=Object.fromEntries(readFileSync(process.env.REMOVAL_STATUS_PATH,"utf8").split(/\r?\n/).flatMap(line=>{
  const m=/^([A-Z_]+)=(?:"([^"]*)"|([^\r\n]*))$/.exec(line);return m?[[m[1],m[2]??m[3]]]:[];
}));
const api=config.API_URL;
if(!api || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api) || !config.ANON_KEY || !config.SERVICE_ROLE_KEY)throw Error("Only disposable loopback allowed");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const service=createClient(api,config.SERVICE_ROLE_KEY,opts);
const anonymous=createClient(api,config.ANON_KEY,opts);
let count=0;
function check(condition,label){assert.ok(condition,label);console.log("REMOVAL PASS "+(++count)+" "+label);}
function ok(r,label){if(r.error)throw Error(label+": "+r.error.message);return r.data;}
async function account(){
  const email=randomUUID()+"@example.test",password="Lab-only-"+randomUUID();
  const created=ok(await service.auth.admin.createUser({email,password,email_confirm:true}),"create synthetic user");
  const client=createClient(api,config.ANON_KEY,opts);
  const signed=ok(await client.auth.signInWithPassword({email,password}),"sign in synthetic user");
  assert.equal(signed.user.id,created.user.id);
  return {id:created.user.id,client};
}
async function pdf(label){
 const d=await PDFDocument.create();d.addPage([300,180]).drawText("FICTIF "+label,{x:20,y:80,size:12});return Buffer.from(await d.save());
}
async function bytes(client,bucket,path){
 const r=await client.storage.from(bucket).download(path);
 return r.error||!r.data?null:Buffer.from(await r.data.arrayBuffer());
}
const hash=b=>createHash("sha256").update(b).digest("hex");
async function sameBytes(client,bucket,path,original,label){
 const actual=await bytes(client,bucket,path);check(actual!==null&&actual.equals(original)&&hash(actual)===hash(original),label);
}
async function item(client,id){
 return ok(await client.from("items").select("*").eq("id",id).maybeSingle(),"read item");
}
async function upload(client,bucket,path,body,mime){
 return ok(await client.storage.from(bucket).upload(path,body,{contentType:mime,upsert:false}),"upload fixture "+bucket);
}
for(const bucket of ["receipts","item-photos"]){
 ok(await service.storage.createBucket(bucket,{public:false,fileSizeLimit:"8MB"}),"create private local bucket");
 check(ok(await service.storage.getBucket(bucket),"bucket info").public===false,bucket+" private");
}
const [a,b,c]=await Promise.all([account(),account(),account()]);
check(a.id!==b.id&&b.id!==c.id,"three real authenticated synthetic accounts");
const H=randomUUID(), P=randomUUID(), S=randomUUID(), M=randomUUID();
ok(await service.from("households").insert({id:H,name:"Foyer fictif",created_by:a.id}),"create household");
ok(await service.from("household_members").insert([{household_id:H,user_id:a.id},{household_id:H,user_id:b.id}]),"members");
const date="2026-12-14";
ok(await a.client.from("items").insert({id:P,user_id:a.id,name:"Objet personnel fictif",purchase_date:date,price:20,warranty_months:24}),"normal personal insertion");
ok(await a.client.from("items").insert({id:S,user_id:a.id,household_id:H,name:"Objet commun fictif",purchase_date:date,price:99,warranty_months:24}),"normal shared insertion");
ok(await a.client.from("maintenance_entries").insert({id:M,item_id:S,created_by:a.id,title:"Intervention fictive",done_date:date}),"normal maintenance insertion");
const personal=await pdf("facture personnelle"),shared=await pdf("facture commune"),concurrent=await pdf("envoi concurrent");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64");
const personalPath=P+"/personnel.pdf",sharedPath=S+"/commun.pdf",photoPath=S+"/photo.png",concurrentPath=S+"/concurrent.pdf";
await upload(a.client,"receipts",personalPath,personal,"application/pdf");
await upload(a.client,"receipts",sharedPath,shared,"application/pdf");
await upload(b.client,"item-photos",photoPath,png,"image/png");
await sameBytes(a.client,"receipts",personalPath,personal,"owner PDF bytes");
await sameBytes(b.client,"receipts",sharedPath,shared,"current member reads shared PDF");
check(await bytes(b.client,"receipts",personalPath)===null,"member cannot read private PDF");
check(await bytes(c.client,"receipts",sharedPath)===null,"outsider cannot read PDF");
check(await bytes(anonymous,"item-photos",photoPath)===null,"anonymous cannot read photo");
const p0=await item(a.client,P),s0=await item(a.client,S);
check(p0.removal_revision===0&&p0.removed_at===null&&s0.removal_revision===0,"initial revisions");
await assert.rejects(requestItemRemoval(b.client,p0,b.id,true));
check(!isItemRemoved(await item(a.client,P)),"foreign personal removal refused");
await assert.rejects(requestItemRemoval(c.client,s0,c.id,true));
check(!isItemRemoved(await item(a.client,S)),"outsider removal refused");
check((await a.client.from("items").delete().eq("id",P)).error!==null,"legacy direct DELETE blocked");
check((await a.client.from("items").update({removed_at:new Date().toISOString()}).eq("id",P)).error!==null,"direct state UPDATE blocked");
const p1=await requestItemRemoval(a.client,p0,a.id,true);
check(p1.revision===1&&isItemRemoved(await item(a.client,P)),"personal removal");
await sameBytes(a.client,"receipts",personalPath,personal,"personal PDF survives removal");
await assert.rejects(requestItemRemoval(a.client,p0,a.id,true));
check((await item(a.client,P)).removal_revision===1,"stale revision refused");
const p2=await requestItemRemoval(a.client,await item(a.client,P),a.id,false);
check(p2.revision===2&&!isItemRemoved(await item(a.client,P)),"personal restoration");
await sameBytes(a.client,"receipts",personalPath,personal,"personal PDF identical after restore");
// Two requests with the same revision and an actual simultaneous PDF upload.
// Retaining the item means the upload remains linked in either order.
const race=await Promise.allSettled([
 requestItemRemoval(a.client,s0,a.id,true),
 requestItemRemoval(b.client,s0,b.id,true),
 upload(b.client,"receipts",concurrentPath,concurrent,"application/pdf"),
]);
check(race[0].status!==race[1].status&&[race[0],race[1]].filter(x=>x.status==="fulfilled").length===1,"one of two concurrent removals succeeds");
check(race[2].status==="fulfilled","concurrent upload remains linked");
const s1=await item(a.client,S);
check(s1.removal_revision===1&&isItemRemoved(s1)&&s1.price===99&&s1.warranty_months===24,"shared row and purchase data retained");
await sameBytes(b.client,"receipts",sharedPath,shared,"shared PDF intact during trash");
await sameBytes(a.client,"item-photos",photoPath,png,"photo intact during trash");
await sameBytes(a.client,"receipts",concurrentPath,concurrent,"concurrent PDF intact during trash");
const entries=ok(await a.client.from("maintenance_entries").select("id,title").eq("item_id",S),"maintenance read");
check(entries.length===1&&entries[0].id===M&&entries[0].title==="Intervention fictive","maintenance retained");
const listing=ok(await b.client.storage.from("receipts").list(S),"library read");
check(listing.some(x=>x.name==="commun.pdf")&&listing.some(x=>x.name==="concurrent.pdf"),"both receipts visible in library");
ok(await service.from("household_members").delete().eq("household_id",H).eq("user_id",b.id),"revoke member");
check(await item(b.client,S)===null&&await bytes(b.client,"receipts",sharedPath)===null,"removed member loses row and PDF access");
await assert.rejects(requestItemRemoval(b.client,s1,b.id,false));
check((await item(a.client,S)).removal_revision===1,"revoked member cannot restore");
const s2=await requestItemRemoval(a.client,s1,a.id,false);
check(s2.revision===2&&!isItemRemoved(await item(a.client,S)),"owner restores shared item");
await sameBytes(a.client,"receipts",sharedPath,shared,"shared PDF identical after restore");
await sameBytes(a.client,"receipts",concurrentPath,concurrent,"concurrent PDF identical after restore");
await sameBytes(a.client,"item-photos",photoPath,png,"photo identical after restore");
check(await bytes(c.client,"receipts",concurrentPath)===null,"restored PDF stays private");
check((await item(a.client,S)).user_id===a.id&&(await item(a.client,S)).household_id===H,"scope unchanged");
console.log("FINAL REMOVAL RECIPE PASS: "+count+" groups, real local Auth and Storage, no hosted data.");
