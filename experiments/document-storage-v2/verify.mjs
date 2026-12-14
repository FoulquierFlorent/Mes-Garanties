// LOCAL LAB ONLY. This is not application code or a production upload service.
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { createLabTrashGateway } from "./trash-gateway.ts";
import {createLabIndependentLibrary} from "./independent-library-gateway.mjs";
import { createLabOriginalUpload, createLabOriginalImportPanelGateway } from "./original-upload-gateway.mjs";
import {createLabUploadReview,createLabUploadReviewPanelGateway} from "./upload-review-gateway.mjs";
import {syntheticHevcContainer} from "./synthetic-hevc.ts";
import { createLabOriginalOcr } from "./original-ocr-gateway.mjs";
import { createLabItemHistoryGateway } from "./history-gateway.ts";
import { projectHistoryPage } from "../../src/lib/item-history.ts";
import { createLabDocumentReuse } from "./duplicate-gateway.mjs";
import { createLabLegacyCopy } from "./legacy-copy-gateway.mjs";
import { saveCommercialChanges } from "../../src/lib/commercial-warranty-save.ts";
import { runWithReceiptBudget } from "../../src/lib/receipt-budget-gate.server.ts";

if (process.env.GITHUB_ACTIONS !== "true" || process.env.MG_LOCAL_STORAGE_LAB !== "1" || !process.env.LAB_STATUS_PATH) {
  throw new Error("Run only in the isolated GitHub Actions laboratory");
}
const config = Object.fromEntries(readFileSync(process.env.LAB_STATUS_PATH, "utf8").split(/\r?\n/).flatMap(line => {
  const m = /^([A-Z_]+)=(?:"([^"]*)"|([^\r\n]*))$/.exec(line);
  return m ? [[m[1], m[2] ?? m[3]]] : [];
}));
const api = config.API_URL;
if (!api || !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api)) throw new Error("Only the disposable loopback API is permitted");
if (!config.ANON_KEY || !config.SERVICE_ROLE_KEY) throw new Error("Local keys unavailable");
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(api, config.SERVICE_ROLE_KEY, opts);
const bucket = "mg-documents-lab";
const table = (client, name) => client.schema("mg_doc_lab").from(name);
const db = name => table(service, name);
const files = client => client.storage.from(bucket);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
let count = 0;
function check(condition, label) {
  assert.ok(condition, label);
  console.log("OK " + String(++count).padStart(2, "0") + " " + label);
}
function ok(response, label) {
  if (response.error) throw new Error(label + ": " + response.error.message);
  return response.data;
}
async function account(label) {
  const email = label + "-" + randomUUID() + "@example.test";
  const password = "Lab-only-" + randomUUID();
  const created = ok(await service.auth.admin.createUser({ email, password, email_confirm: true }), "create synthetic user");
  const client = createClient(api, config.ANON_KEY, opts);
  const signed = ok(await client.auth.signInWithPassword({ email, password }), "authenticate synthetic user");
  assert.equal(signed.user.id, created.user.id);
  return { client, id: created.user.id, email, password };
}
async function pdf(label) {
  const document = await PDFDocument.create();
  const page = document.addPage([300, 180]);
  page.drawText("TEST FICTIF - " + label, { x: 20, y: 120, size: 12 });
  return Buffer.from(await document.save());
}
async function readOriginal(client, id) {
  const r = await files(client).download("documents/" + id);
  if (r.error || !r.data) return null;
  return Buffer.from(await r.data.arrayBuffer());
}
async function expectBytes(client, id, expected, label) {
  const actual = await readOriginal(client, id);
  check(actual !== null && actual.equals(expected) && hash(actual) === hash(expected), label);
}
async function denyBytes(client, id, label) {
  check(await readOriginal(client, id) === null, label);
}
async function insert(name, rows) {
  ok(await db(name).insert(rows), "fixture insert " + name);
}
async function list(client, view, id) {
  let q = table(client, view).select("*");
  if (id) q = q.eq("id", id);
  return ok(await q, "query " + view);
}
async function setTrash(client, name, id, value) {
  return ok(await table(client, name).update({ trashed_at: value }).eq("id", id).select("id,trashed_at"), "trash state");
}

// Trusted importer fixture: bytes are uploaded without overwrite, read back,
// checked against their expected SHA-256 and length, and only then registered.
// This deliberately models the trust boundary, not a public upload endpoint.
async function registerVerified(id, owner, household, original, expected) {
  const stored = await readOriginal(service, id);
  if (!stored || stored.length !== expected.length || hash(stored) !== hash(expected)) return false;
  const r = await db("documents").insert({
    id, owner_id: owner, household_id: household, original_name: original,
    byte_size: stored.length, sha256: hash(stored),
  });
  return !r.error;
}
async function store(id, owner, household, original, bytes) {
  ok(await files(service).upload("documents/" + id, bytes, { contentType: "application/pdf", upsert: false }), "upload fixture PDF");
  assert.equal(await registerVerified(id, owner, household, original, bytes), true);
}

const [a,b,c,d,e] = await Promise.all(["owner","member","reader","outside","admin"].map(account));
check([a,b,c,d,e].every(u => u.id), "five accounts authenticated through real local Supabase Auth");
const H = randomUUID(), K = randomUUID();
await insert("households", [{ id:H },{ id:K }]);
await insert("members", [
  { household_id:H,user_id:a.id,role:"owner" },{ household_id:H,user_id:b.id,role:"member" },
  { household_id:H,user_id:c.id,role:"reader" },{ household_id:H,user_id:e.id,role:"admin" },
  { household_id:K,user_id:d.id,role:"owner" },
]);
const I1=randomUUID(), I2=randomUUID(), IP=randomUUID(), IK=randomUUID(), IB=randomUUID();
await insert("items", [
  { id:I1,owner_id:a.id,household_id:H,name:"Objet 1" },{ id:I2,owner_id:a.id,household_id:H,name:"Objet 2" },
  { id:IP,owner_id:a.id,household_id:null,name:"Personnel" },{ id:IK,owner_id:d.id,household_id:K,name:"Exterieur" },
  { id:IB,owner_id:b.id,household_id:H,name:"Membre" },
]);
ok(await service.storage.createBucket(bucket,{ public:false, fileSizeLimit: "8MB", allowedMimeTypes:["application/pdf","image/jpeg","image/png","image/webp","image/heic","image/heif"] }), "create private bucket");
const bucketInfo=ok(await service.storage.getBucket(bucket),"bucket inspection");
check(bucketInfo.public === false,"bucket is private");

const shared=randomUUID(), personal=randomUUID(), other=randomUUID(), member=randomUUID(), pending=randomUUID();
const sharedBytes=await pdf("facture commune"), personalBytes=await pdf("personnel"), memberBytes=await pdf("membre"), pendingBytes=await pdf("en attente");
await store(shared,a.id,H,"facture-commune.pdf",sharedBytes);
await store(personal,a.id,null,"facture-personnelle.pdf",personalBytes);
await store(other,d.id,K,"meme-empreinte.pdf",sharedBytes);
await store(member,b.id,H,"membre.pdf",memberBytes);
check((await list(a.client,"library")).length===3,"owner lists only personal and current household originals");
check((await list(d.client,"library")).length===1,"other household cannot enumerate original metadata");
check((await list(c.client,"library",personal)).length===0,"reader cannot list personal document");
const anonymous=createClient(api,config.ANON_KEY,opts);
await denyBytes(anonymous,shared,"anonymous direct byte access denied");
const publicUrl=files(service).getPublicUrl("documents/"+shared).data.publicUrl;
const publicResponse=await fetch(publicUrl);
check(!publicResponse.ok,"public URL does not expose the private original");

await expectBytes(a.client,shared,sharedBytes,"owner receives identical PDF bytes");
await expectBytes(b.client,shared,sharedBytes,"member receives authorized shared PDF");
await expectBytes(c.client,shared,sharedBytes,"reader may read active shared PDF");
await denyBytes(d.client,shared,"foreign household cannot download even with exact path");
await denyBytes(b.client,personal,"personal original inaccessible to other member");
await denyBytes(a.client,other,"identical hash in another household grants no access");
await expectBytes(d.client,other,sharedBytes,"other household retains its own identical original");
await expectBytes(a.client,personal,personalBytes,"personal document accessible to its owner");
check((await table(a.client,"documents").insert({ id:randomUUID(),owner_id:a.id,original_name:"forged.pdf",byte_size:1,sha256:"a".repeat(64) })).error!==null,"client cannot forge verified document metadata");
const forbiddenUpload=await files(b.client).upload("documents/"+randomUUID(),sharedBytes,{contentType:"application/pdf",upsert:false});
check(forbiddenUpload.error!==null,"member cannot bypass the trusted upload protocol");
const overwrite=await files(b.client).upload("documents/"+shared,personalBytes,{contentType:"application/pdf",upsert:true});
check(overwrite.error!==null,"member cannot overwrite shared original");
await files(b.client).remove(["documents/"+shared]); // RLS may return empty result rather than an error.
await expectBytes(service,shared,sharedBytes,"direct client deletion did not remove the bytes");

const scope="h:"+H;
ok(await table(a.client,"links").insert([{document_id:shared,item_id:I1,scope_key:scope},{document_id:shared,item_id:I2,scope_key:scope}]),"link one invoice");
check((await list(a.client,"links")).length===2,"one document linked to two objects");
check((await files(service).list("documents",{limit:100})).data.length===4,"two links do not create a second physical file");
check((await table(a.client,"links").insert({document_id:personal,item_id:I1,scope_key:scope})).error!==null,"private invoice cannot be linked into household");
check((await table(a.client,"links").insert({document_id:shared,item_id:IK,scope_key:scope})).error!==null,"cross-household link refused");
check((await table(c.client,"links").insert({document_id:shared,item_id:IB,scope_key:scope})).error!==null,"reader cannot create a link");
check((await setTrash(c.client,"documents",shared,new Date().toISOString())).length===0,"reader cannot trash invoice");
check((await setTrash(b.client,"documents",shared,new Date().toISOString())).length===0,"member cannot trash another member's invoice");

check((await setTrash(e.client,"items",I1,"2000-01-01T00:00:00Z")).length===1,"admin puts item into trash");
await expectBytes(b.client,shared,sharedBytes,"trashing one object preserves shared original");
check((await list(a.client,"links")).length===1,"link to trashed object is hidden");
check((await setTrash(e.client,"items",I1,null)).length===1,"admin restores item");
check((await list(a.client,"links")).length===2,"item restoration revives the link");
const trashed=await setTrash(e.client,"documents",shared,"2000-01-01T00:00:00Z");
check(trashed.length===1 && Date.parse(trashed[0].trashed_at)>Date.parse("2026-01-01"),"trash timestamp is generated on server");
check((await list(a.client,"document_trash",shared)).length===1,"manager sees document in trash");
check((await list(c.client,"document_trash",shared)).length===0,"reader cannot see trash metadata");
await denyBytes(c.client,shared,"reader cannot fetch trashed bytes");
await denyBytes(a.client,shared,"normal owner download requires restoration first");
await expectBytes(service,shared,sharedBytes,"original bytes remain intact while in trash");
check((await setTrash(e.client,"documents",shared,null)).length===1,"admin restores invoice");
await expectBytes(c.client,shared,sharedBytes,"restored PDF byte-for-byte identical for reader");
check((await list(a.client,"links")).length===2,"document restoration revives both links");
ok(await table(a.client,"links").delete().eq("document_id",shared).eq("item_id",I1),"unlink first item");
ok(await db("items").delete().eq("id",I2),"privileged removal of last linked item in test");
check((await list(a.client,"links")).length===0,"last link removed");
await expectBytes(a.client,shared,sharedBytes,"unclassified invoice survives last object deletion");

ok(await files(service).upload("documents/"+pending,pendingBytes,{contentType:"application/pdf",upsert:false}),"interrupted upload fixture");
await denyBytes(a.client,pending,"unregistered bytes remain inaccessible");
check(!(await registerVerified(pending,a.id,H,"pending.pdf",sharedBytes)),"incorrect hash/size prevents metadata publication");
check((await list(a.client,"library",pending)).length===0,"failed verification does not create visible document");
check(await registerVerified(pending,a.id,H,"pending.pdf",pendingBytes),"retry registers original after successful integrity verification");
await expectBytes(a.client,pending,pendingBytes,"retried import preserves original bytes");
check(!(await registerVerified(pending,a.id,H,"pending.pdf",pendingBytes)),"duplicate registration cannot create second row");
const duplicate=await files(service).upload("documents/"+pending,sharedBytes,{contentType:"application/pdf",upsert:false});
check(duplicate.error!==null,"second upload cannot overwrite existing original");
await expectBytes(a.client,pending,pendingBytes,"duplicate upload leaves first verified bytes intact");

// Concurrent requests reserve one ID in PostgreSQL before either may write.
// A failed reservation never touches Storage. This is a trusted lab service,
// not a production endpoint; the client may not choose another user's owner ID.
const racingId=randomUUID();
const candidates=[await pdf("import concurrent A"),await pdf("import concurrent B")];
const tokens=[randomUUID(),randomUUID()];
const rpc=(client,name,args)=>client.schema("mg_doc_lab").rpc(name,args);
const claimArgs=(id,token,owner,household,bytes)=>({
  p_id:id,p_token:token,p_owner:owner,p_household:household,
  p_name:"concurrent.pdf",p_size:bytes.length,p_hash:hash(bytes)
});
const claims=candidates.map((bytes,index)=>claimArgs(racingId,tokens[index],a.id,H,bytes));
check((await rpc(b.client,"claim_upload",claims[0])).error!==null,
  "untrusted client cannot reserve privileged upload");
check((await table(b.client,"upload_intents").select("*")).error!==null,
  "untrusted client cannot enumerate reservations");
const results=await Promise.all(claims.map(args=>rpc(service,"claim_upload",args)));
const winners=results.flatMap((result,index)=>ok(result,"claim import")===true?[index]:[]);
check(winners.length===1,"exactly one concurrent request reserves the path");
const winner=winners[0], loser=1-winner;
const winningBytes=candidates[winner], losingBytes=candidates[loser];
ok(await files(service).upload("documents/"+racingId,winningBytes,{contentType:"application/pdf",upsert:false}),"only winner uploads");
await expectBytes(service,racingId,winningBytes,"reserved path contains winning bytes");
await denyBytes(a.client,racingId,"reserved bytes private until publication");
const publishArgs=(token,bytes)=>({p_id:racingId,p_token:token,p_size:bytes.length,p_hash:hash(bytes)});
const publish=async (token,expected)=>{
  const stored=await readOriginal(service,racingId);
  if(!stored||stored.length!==expected.length||hash(stored)!==hash(expected))return false;
  return ok(await rpc(service,"publish_upload",publishArgs(token,stored)),"publish verified original");
};
check((await rpc(a.client,"publish_upload",publishArgs(tokens[winner],winningBytes))).error!==null,
  "untrusted client cannot publish reserved bytes");
check(!(await publish(tokens[loser],losingBytes)),"incorrect expected bytes cannot be published");
check(!(await publish(tokens[loser],winningBytes)),"wrong reservation token cannot publish verified bytes");
check((await list(a.client,"library",racingId)).length===0,"failed publication leaves document private");
const competingRegistrations=await Promise.all([
  publish(tokens[winner],winningBytes),publish(tokens[winner],winningBytes)
]);
check(competingRegistrations.every(Boolean),"concurrent verified publication is idempotent");
check((await list(a.client,"library",racingId)).length===1,"concurrent publication creates exactly one document");
check(ok(await rpc(service,"claim_upload",claims[loser]),"reclaim published path")===false,
  "published path cannot be claimed again");
await expectBytes(a.client,racingId,winningBytes,"published original has intact bytes");

// Simulate a process stopping after upload but before publication. A restarted
// trusted worker with the original reservation can verify and publish existing
// bytes without uploading again. An absent/incorrect object remains private.
const resumeId=randomUUID(), resumeToken=randomUUID();
const resumeBytes=await pdf("reprise apres interruption");
const resumeArgs=claimArgs(resumeId,resumeToken,a.id,H,resumeBytes);
check(ok(await rpc(service,"claim_upload",resumeArgs),"reserve interrupted import")===true,"interrupted import reserves one identifier");
check(await readOriginal(service,resumeId)===null,"reservation alone creates no bytes");
async function recoverExisting(id,token,expected){
  const stored=await readOriginal(service,id);
  if(!stored||stored.length!==expected.length||hash(stored)!==hash(expected))return false;
  return ok(await rpc(service,"publish_upload",{p_id:id,p_token:token,p_size:stored.length,p_hash:hash(stored)}),"recover original");
}
check(!(await recoverExisting(resumeId,resumeToken,resumeBytes)),"missing bytes cannot be published during recovery");
check(ok(await rpc(service,"claim_upload",{...resumeArgs,p_token:randomUUID()}),"competing recovery")===false,"new worker cannot take over an unresolved reservation");
ok(await files(service).upload("documents/"+resumeId,resumeBytes,{contentType:"application/pdf",upsert:false}),"original worker uploads once");
await denyBytes(a.client,resumeId,"uploaded but unpublished original remains private after interruption");
check(!(await recoverExisting(resumeId,resumeToken,personalBytes)),"recovery rejects mismatching content");
check(await recoverExisting(resumeId,resumeToken,resumeBytes),"restarted worker publishes previously uploaded original");
check(await recoverExisting(resumeId,resumeToken,resumeBytes),"retry after lost publish response is idempotent");
await expectBytes(a.client,resumeId,resumeBytes,"recovery preserves exact bytes without a second upload");
check((await list(a.client,"library",resumeId)).length===1,"recovered document appears exactly once");

// Verify rights at reservation and again at publication. Bytes from an
// interrupted import by a removed member stay quarantined, never reassigned.
const readerId=randomUUID();
check(ok(await rpc(service,"claim_upload",claimArgs(readerId,randomUUID(),c.id,H,resumeBytes)),"reader reservation")===false,"reader cannot reserve an import");
const revokedId=randomUUID(), revokedToken=randomUUID();
const revokedBytes=await pdf("membre retire avant publication");
check(ok(await rpc(service,"claim_upload",claimArgs(revokedId,revokedToken,b.id,H,revokedBytes)),"member reservation")===true,"active member can reserve import before removal");
ok(await files(service).upload("documents/"+revokedId,revokedBytes,{contentType:"application/pdf",upsert:false}),"member uploads pending bytes");
await denyBytes(b.client,revokedId,"pending member upload is not yet visible");

// Repeated trash requests must not reset the retention clock. Repeated restores
// must not duplicate metadata, links or physical files.
const trashRace=await Promise.all([
  setTrash(a.client,"documents",racingId,"2000-01-01T00:00:00Z"),
  setTrash(e.client,"documents",racingId,"2001-01-01T00:00:00Z")
]);
check(trashRace.every(rows=>rows.length===1) &&
  trashRace[0][0].trashed_at===trashRace[1][0].trashed_at,
  "concurrent trash requests retain one server-generated timestamp");
await denyBytes(b.client,racingId,"trashed concurrent import inaccessible to household member");
await expectBytes(service,racingId,winningBytes,"trash race preserves original bytes");
const restoreRace=await Promise.all([
  setTrash(a.client,"documents",racingId,null),
  setTrash(e.client,"documents",racingId,null)
]);
check(restoreRace.every(rows=>rows.length===1 && rows[0].trashed_at===null),
  "concurrent restores converge on one active state");
check((await list(a.client,"library",racingId)).length===1 &&
  (await list(a.client,"document_trash",racingId)).length===0,
  "concurrent restoration leaves one active record and no trash record");
await expectBytes(c.client,racingId,winningBytes,"restored concurrent import retains exact original bytes");

// A foreign household cannot mint a signed URL, even knowing the exact key.
// Previously issued signed links have a separate expiry/revocation risk and are
// intentionally not asserted to be immediately revocable.
const foreignSigned=await files(d.client).createSignedUrl("documents/"+racingId,30);
check(foreignSigned.error!==null,"foreign household cannot create a signed download URL");

// Exercise the exact UI gateway contract through actual end-user JWTs.
const signal=()=>new AbortController().signal;
async function gatewayFor(user,extra={}){
  const session=ok(await user.client.auth.getSession(),"local user session").session;
  assert.ok(session?.access_token);
  // Server-only fixture: authenticate the supplied fixed JWT independently;
  // never derive the actor from the entry or from a caller-selected user ID.
  const restoreTrackedItem=async(entry,accessToken,signal,householdId)=>{
    signal.throwIfAborted();
    const verified=ok(await service.auth.getUser(accessToken),"verify restoration JWT").user;
    signal.throwIfAborted();
    if(!verified?.id)return null;
    const baseArgs={p_actor:verified.id,p_item:entry.id,p_revision:entry.revision,p_expected_trash:entry.trashedAt};
    const saved=ok(await rpc(service,householdId===undefined?"save_tracked_item_trash":"restore_scoped_tracked_item",
      householdId===undefined?{...baseArgs,p_trash:false}:{...baseArgs,p_household:householdId}),"restore tracked item");
    signal.throwIfAborted();
    return saved;
  };
  return createLabTrashGateway({api,anonKey:config.ANON_KEY,accessToken:session.access_token,expectedUserId:user.id,restoreTrackedItem,...extra});
}
const [ownerGateway,memberGateway,readerGateway,outsideGateway,adminGateway]=await Promise.all([a,b,c,d,e].map(u=>gatewayFor(u)));
const itemTrash=await setTrash(a.client,"items",I1,"2000-01-01T00:00:00Z");
const docTrash=await setTrash(a.client,"documents",racingId,"2000-01-01T00:00:00Z");
const personalTrash=await setTrash(a.client,"documents",personal,"2000-01-01T00:00:00Z");
assert.equal(itemTrash.length,1); assert.equal(docTrash.length,1); assert.equal(personalTrash.length,1);
const ownerPage=await ownerGateway.list(signal());
const gatewayItem=ownerPage.entries.find(x=>x.id===I1&&x.kind==="item");
const gatewayDoc=ownerPage.entries.find(x=>x.id===racingId&&x.kind==="document");
const gatewayPersonal=ownerPage.entries.find(x=>x.id===personal&&x.kind==="document");
check(ownerPage.complete&&gatewayItem?.shared===true&&gatewayDoc?.shared===true&&gatewayPersonal?.shared===false,"UI gateway distinguishes object, shared invoice and personal invoice");
assert.ok(gatewayItem&&gatewayDoc&&gatewayPersonal);
check((await readerGateway.list(signal())).entries.length===0,"UI gateway hides trash from read-only member");
check((await outsideGateway.list(signal())).entries.length===0,"UI gateway hides foreign household trash");
check(!(await adminGateway.list(signal())).entries.some(x=>x.id===personal),"UI gateway hides personal trash from household admin");
const paged=await gatewayFor(a,{pageSize:1,maxPages:10});
const pagedResult=await paged.list(signal());
check(pagedResult.complete&&pagedResult.entries.length===ownerPage.entries.length&&new Set(pagedResult.entries.map(x=>x.kind+":"+x.id)).size===ownerPage.entries.length,"UI gateway keyset pagination lists each authorized entry once");
const capped=await gatewayFor(a,{pageSize:1,maxPages:1});
check(!(await capped.list(signal())).complete,"UI gateway reports capped listing as incomplete");
check((await readerGateway.restore(gatewayDoc,signal())).status==="not_available","UI gateway denies read-only restoration");
check((await memberGateway.restore(gatewayDoc,signal())).status==="not_available","UI gateway denies member restoration of another owner's document");
check((await outsideGateway.restore(gatewayDoc,signal())).status==="not_available","UI gateway denies foreign restoration with exact ID and timestamp");
check((await adminGateway.restore(gatewayPersonal,signal())).status==="not_available","UI gateway denies admin restoration of personal document");
check((await ownerGateway.restore({...gatewayDoc,trashedAt:"2000-01-01T00:00:00Z"},signal())).status==="not_available","UI gateway denies stale confirmation");
const gatewayRace=await Promise.all([ownerGateway.restore(gatewayDoc,signal()),adminGateway.restore(gatewayDoc,signal())]);
check(gatewayRace.filter(x=>x.status==="restored").length===1,"UI gateway confirms exactly one concurrent conditional restoration");
await expectBytes(a.client,racingId,winningBytes,"UI gateway restoration preserves original PDF");
check((await ownerGateway.restore(gatewayItem,signal())).status==="restored","UI gateway restores selected object separately");
check((await ownerGateway.restore(gatewayPersonal,signal())).status==="restored","UI gateway restores personal original separately");
await expectBytes(a.client,personal,personalBytes,"UI gateway personal restoration preserves original PDF");
const again=await setTrash(a.client,"documents",racingId,"2000-01-01T00:00:00Z");
assert.equal(again.length,1);
const freshDoc=(await ownerGateway.list(signal())).entries.find(x=>x.id===racingId&&x.kind==="document");
assert.ok(freshDoc);
check(freshDoc.trashedAt!==gatewayDoc.trashedAt&&(await ownerGateway.restore(gatewayDoc,signal())).status==="not_available","old confirmation cannot restore a newly trashed version");
check((await ownerGateway.restore(freshDoc,signal())).status==="restored","fresh confirmation restores the newly trashed version");
const memberTrash=await setTrash(b.client,"documents",member,"2000-01-01T00:00:00Z");
assert.equal(memberTrash.length,1);
const memberEntry=(await memberGateway.list(signal())).entries.find(x=>x.id===member&&x.kind==="document");
assert.ok(memberEntry);
check(memberEntry.shared,"member can see own shared invoice in trash");
const cancelled=new AbortController(); cancelled.abort();
await assert.rejects(ownerGateway.list(cancelled.signal));
check(true,"UI gateway rejects already cancelled listing");

// Real JWT / transactional warranty persistence and history. No hosted database.
const warrantyDetails={store:{provider:"Vendeur fictif",contract_file:"synthetic.pdf"},base:{start_date:"2026-01-01"},damage_theft_insurance:{contract_number:"fixture"}};
const warrantySeed=id=>({id,revision:0,purchase_date:"2026-01-01",warranty_months:24,store_warranty_years:2,brand_warranty_years:3,warranty_details:warrantyDetails});
await insert("warranty_records",[warrantySeed(I1),warrantySeed(IP),warrantySeed(IB)]);
const readWarranty=async (client,id)=>ok(await table(client,"warranty_records").select("*").eq("id",id).maybeSingle(),"read warranty");
const historyFor=async (client,id)=>ok(await table(client,"warranty_history").select("*").eq("item_id",id).order("revision"),"read journal");
const ownKey=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const termsGateway=user=>({
  async compareAndSet(id,revision,patch,signal){
    signal.throwIfAborted();
    const verified=ok(await user.client.auth.getUser(),"verify local JWT");
    signal.throwIfAborted();
    assert.ok(verified.user?.id===user.id);
    // Translate the selected keys only. Never accept full details or actor from a request.
    const allTerms=patch.warranty_details.commercial_terms_v1;
    const changes=Object.fromEntries(["store","brand","constructor","extension","repair"].flatMap(key=>
      ownKey(patch,key+"_warranty_years")&&patch[key+"_warranty_years"]===null&&ownKey(allTerms,key)?[[key,allTerms[key]]]:[]));
    const result=ok(await rpc(service,"save_commercial_terms",{p_actor:verified.user.id,p_item:id,p_revision:revision,p_changes:changes}),"server warranty save");
    signal.throwIfAborted();
    return result;
  }
});
const baseline=await readWarranty(a.client,I1);
assert.ok(baseline);
const sixMonths={mode:"months",startDate:"2026-01-01",months:6};
const lifetimeTerm={mode:"lifetime",startDate:"2026-01-01"};
const deniedRpc=await rpc(b.client,"save_commercial_terms",{p_actor:a.id,p_item:I1,p_revision:0,p_changes:{store:sixMonths}});
check(deniedRpc.error!==null,"untrusted client cannot impersonate another actor through save RPC");
const directEdit=await table(a.client,"warranty_records").update({revision:1}).eq("id",I1);
check(directEdit.error!==null,"direct client cannot bypass revision protocol");
for(const user of [b,c,d]){
  const result=await saveCommercialChanges(termsGateway(user),baseline,{store:sixMonths},signal());
  check(result.status==="conflict","unauthorized warranty update is rejected by current scope");
}
check((await readWarranty(a.client,I1)).revision===0&&(await historyFor(a.client,I1)).length===0,"denied mutations never change state or create history");
const invalidSave=ok(await rpc(service,"save_commercial_terms",{p_actor:a.id,p_item:I1,p_revision:0,p_changes:{store:{mode:"date",startDate:"2026-02-01",endDate:"2026-01-01"}}}),"invalid term");
check(invalidSave===null,"server rejects invalid contract date independently of UI");
const legalSave=ok(await rpc(service,"save_commercial_terms",{p_actor:a.id,p_item:I1,p_revision:0,p_changes:{base:sixMonths}}),"legal change");
check(legalSave===null,"server rejects changes to legal warranty through commercial RPC");
const competingWarrantySaves=await Promise.all([
  saveCommercialChanges(termsGateway(a),baseline,{store:sixMonths},signal()),
  saveCommercialChanges(termsGateway(e),baseline,{brand:lifetimeTerm},signal())
]);
check(competingWarrantySaves.filter(r=>r.status==="saved").length===1&&competingWarrantySaves.filter(r=>r.status==="conflict").length===1,"exactly one concurrent warranty mutation wins the revision");
let after=await readWarranty(a.client,I1);
const firstHistory=await historyFor(a.client,I1);
check(after.revision===1&&firstHistory.length===1&&firstHistory[0].revision===1,"warranty update and single history event commit together");
const winnerKey=competingWarrantySaves[0].status==="saved"?"store":"brand";
check(firstHistory[0].actor_id===(winnerKey==="store"?a.id:e.id)&&firstHistory[0].changes[0].key===winnerKey,"history stores verified actor and exact changed category");
check(JSON.stringify(firstHistory[0].changes[0].before).includes("legacyYears")&&Date.parse(firstHistory[0].changed_at)>0,"history records prior duration and server time");
check(after.warranty_months===24&&after.warranty_details.store.contract_file==="synthetic.pdf"&&after.warranty_details.damage_theft_insurance.contract_number==="fixture","warranty edit preserves legal coverage, contract and insurance");
const loserKey=winnerKey==="store"?"brand":"store";
const loserTerm=loserKey==="store"?sixMonths:lifetimeTerm;
check((await saveCommercialChanges(termsGateway(e),baseline,{[loserKey]:loserTerm},signal())).status==="conflict","stale form cannot overwrite saved warranty");
check((await saveCommercialChanges(termsGateway(e),after,{[loserKey]:loserTerm},signal())).status==="saved","fresh explicit confirmation preserves both independent changes");
after=await readWarranty(a.client,I1);
check(after.revision===2&&after.store_warranty_years===null&&after.brand_warranty_years===null&&after.warranty_details.commercial_terms_v1.store.months===6&&after.warranty_details.commercial_terms_v1.brand.mode==="lifetime","both custom terms saved and obsolete legacy deadlines retired");
check((await historyFor(a.client,I1)).length===2,"each confirmed revision produces one journal row");
check((await historyFor(d.client,I1)).length===0&&(await historyFor(e.client,IP)).length===0,"history cannot expose foreign or personal items");
const tamper=await table(a.client,"warranty_history").update({actor_id:d.id}).eq("item_id",I1);
const erase=await table(a.client,"warranty_history").delete().eq("item_id",I1);
check(tamper.error!==null&&erase.error!==null&&(await historyFor(a.client,I1)).length===2,"client cannot edit or erase journal");
const memberBaseline=await readWarranty(b.client,IB);
check((await saveCommercialChanges(termsGateway(b),memberBaseline,{constructor:sixMonths},signal())).status==="saved","member can modify own shared warranty including constructor key");
const memberAfter=await readWarranty(b.client,IB);
check((await historyFor(a.client,IB))[0].actor_id===b.id,"journal attributes own shared item edit to its member");

// Extend one shared revision across price, purchase information, warranty
// edits, repair addition and links. Journal only the allowed fields.
async function itemMutation(user,name,args){
  const u=ok(await user.client.auth.getUser(),"verify local user for item change").user;
  assert.equal(u?.id,user.id);
  return ok(await rpc(service,name,{...args,p_actor:u.id}),"item mutation");
}
const fields=(user,id,revision,changes)=>itemMutation(user,"save_item_fields",{p_item:id,p_revision:revision,p_changes:changes});
const linkChange=(user,id,revision,document,attach)=>itemMutation(user,"save_item_document_link",{p_item:id,p_revision:revision,p_document:document,p_attach:attach});
const rev2=await readWarranty(a.client,I1);
const directFieldRpc=await rpc(b.client,"save_item_fields",{p_actor:a.id,p_item:I1,p_revision:2,p_changes:{price:1}});
check(directFieldRpc.error!==null,"untrusted client cannot call privileged item mutation");
check(await fields(b,I1,2,{price:1})===null&&await fields(c,I1,2,{price:1})===null&&await fields(d,I1,2,{price:1})===null,"item edits follow current owner, admin and household role");
check(await fields(a,I1,2,{price:-1})===null&&await fields(a,I1,2,{price:1.234})===null&&await fields(a,I1,2,{purchase_date:"2026-02-31"})===null,"server rejects invalid price and dates");
check(await fields(a,I1,2,{price:50,warranty_months:99})===null,"unknown field rejects entire mixed edit");
check((await readWarranty(a.client,I1)).revision===2&&(await historyFor(a.client,I1)).length===2,"invalid and unauthorized edits create no history");
const info=await fields(a,I1,2,{price:149.90,purchase_date:"2026-01-03",order_date:"2026-01-02",order_number:"SYNTHETIC-PRIVATE-REFERENCE"});
check(info?.revision===3&&Number(info.price)===149.9&&info.purchase_date==="2026-01-03"&&info.order_date==="2026-01-02","purchase fields and price save atomically");
check(info.warranty_months===24&&info.warranty_details.commercial_terms_v1.store.months===6,"item edit preserves recorded warranty terms");
let audit=await historyFor(a.client,I1);
const infoEvent=audit[2];
check(infoEvent.actor_id===a.id&&infoEvent.revision===3&&infoEvent.changes.some(x=>x.key==="price"&&x.before===null&&Number(x.after)===149.9),"price history records actor and exact previous and new amount");
check(infoEvent.changes.some(x=>x.key==="purchase_date"&&x.before==="2026-01-01"&&x.after==="2026-01-03")&&infoEvent.changes.some(x=>x.key==="order_number"&&x.changed===true)&&!JSON.stringify(infoEvent).includes("SYNTHETIC-PRIVATE-REFERENCE"),"purchase history records dates but not private order reference");
check(await fields(a,I1,3,{price:149.90})===null&&(await historyFor(a.client,I1)).length===3,"unchanged values do not create misleading history");
check((await saveCommercialChanges(termsGateway(a),rev2,{repair:sixMonths},signal())).status==="conflict","stale warranty editor cannot overwrite later item edit");
const raceBase=await readWarranty(a.client,I1);
const fieldRace=await Promise.all([fields(a,I1,3,{price:175}),saveCommercialChanges(termsGateway(e),raceBase,{extension:sixMonths},signal())]);
check(Number(fieldRace[0]!==null)+Number(fieldRace[1].status==="saved")===1&&(await readWarranty(a.client,I1)).revision===4,"item edit and warranty edit share one concurrency lock");
const repairId=randomUUID();
const repairEntry={id:repairId,type:"paid",returnDate:"2026-10-01",amount:25};
check(await fields(a,I1,4,{add_repair:{...repairEntry,returnDate:"2026-02-30"}})===null,"invalid repair date rejected");
const repairSave=await fields(e,I1,4,{add_repair:repairEntry});
check(repairSave?.revision===5&&repairSave.repairs.length===1&&repairSave.repairs[0].id===repairId,"repair addition saved with same revision");
audit=await historyFor(a.client,I1);
check(audit[4].actor_id===e.id&&audit[4].changes[0].key==="repair_added"&&audit[4].changes[0].repairId===repairId,"repair history records event and authenticated author");
check(await fields(a,I1,5,{add_repair:repairEntry})===null,"duplicate repair addition does not create second event");
const rawLink=await table(a.client,"links").insert({document_id:shared,item_id:I1,scope_key:"h:"+H});
check(rawLink.error!==null,"tracked item cannot bypass journal through direct link creation");
check(await linkChange(a,I1,5,personal,true)===null&&await linkChange(d,I1,5,shared,true)===null,"link update refuses private or unauthorized document scope");
const attached=await linkChange(a,I1,5,shared,true);
check(attached?.revision===6&&(await list(a.client,"links")).some(x=>x.document_id===shared&&x.item_id===I1),"document link and history commit together");
audit=await historyFor(a.client,I1);
check(audit[5].changes[0].key==="document_attached"&&audit[5].changes[0].documentId===shared&&!JSON.stringify(audit[5]).includes("facture-commune.pdf"),"attachment history stores opaque ID, not filename");
await table(a.client,"links").delete().eq("document_id",shared).eq("item_id",I1);
check((await list(a.client,"links")).some(x=>x.document_id===shared&&x.item_id===I1),"direct unlink cannot bypass tracked journal");
check(await linkChange(a,I1,5,shared,false)===null,"stale unlink refused");
check((await linkChange(e,I1,6,shared,false))?.revision===7,"admin can unlink with current revision");
await expectBytes(a.client,shared,sharedBytes,"journaled unlink preserves exact original PDF");
audit=await historyFor(a.client,I1);
check(audit.length===7&&audit[6].changes[0].key==="document_detached"&&audit[6].actor_id===e.id,"unlink history and prior events remain intact");
check((await historyFor(d.client,I1)).length===0,"extended journal remains private across households");

// Repair edit/removal and tracked item trash/restoration share the journal.
check(await fields(a,I1,7,{edit_repair:{...repairEntry,amount:-1}})===null,"invalid repair edit rejected");
check(await fields(a,I1,7,{edit_repair:{...repairEntry,id:randomUUID()}})===null,"nonexistent repair cannot be edited");
const changedRepair={...repairEntry,amount:35};
const edited=await fields(e,I1,7,{edit_repair:changedRepair});
check(edited?.revision===8&&edited.repairs.length===1&&edited.repairs[0].amount===35,"repair edit updates one record and revision");
check((await historyFor(a.client,I1))[7].changes[0].key==="repair_edited","repair edit recorded in history");
check(await fields(a,I1,8,{edit_repair:changedRepair})===null,"unchanged repair does not add a journal entry");
check(await fields(a,I1,7,{remove_repair:repairId})===null,"stale repair deletion refused");
const removed=await fields(a,I1,8,{remove_repair:repairId});
check(removed?.revision===9&&removed.repairs.length===0,"repair removal updates same revision");
check((await historyFor(a.client,I1))[8].changes[0].key==="repair_removed"&&await fields(a,I1,9,{remove_repair:repairId})===null,"repair removal journaled once");
const relinked=await linkChange(a,I1,9,shared,true);
check(relinked?.revision===10,"tracked item has an original invoice link before trash");
const trashItem=(user,id,revision,trash,expected)=>itemMutation(user,"save_tracked_item_trash",{p_item:id,p_revision:revision,p_trash:trash,p_expected_trash:expected});
check((await setTrash(a.client,"items",I1,"2000-01-01T00:00:00Z")).length===0,"direct tracked item trash cannot bypass journal");
check(await trashItem(b,I1,10,true,null)===null&&await trashItem(d,I1,10,true,null)===null,"unauthorized tracked item trash refused");
const journalTrash=await trashItem(a,I1,10,true,null);
check(journalTrash?.revision===11&&typeof journalTrash.trashed_at==="string","tracked item trash and revision committed atomically");
check((await historyFor(a.client,I1))[10].changes[0].key==="item_trashed","manager can read journal while item is trashed");
check((await historyFor(c.client,I1)).length===0&&(await readWarranty(c.client,I1))===null,"reader cannot see trashed item history");
await expectBytes(b.client,shared,sharedBytes,"tracked item trash does not erase associated invoice");
check(await fields(a,I1,11,{price:1})===null,"trashed item cannot be edited");
check((await setTrash(a.client,"items",I1,null)).length===0,"direct tracked item restore cannot bypass journal");
check(await trashItem(a,I1,10,false,journalTrash.trashed_at)===null&&await trashItem(a,I1,11,false,"2000-01-01T00:00:00Z")===null,"stale revision or timestamp prevents tracked restoration");
const trackedEntry=(await ownerGateway.list(signal())).entries.find(x=>x.id===I1&&x.kind==="item");
assert.ok(trackedEntry);
check(trackedEntry.revision===11&&trackedEntry.trashedAt===journalTrash.trashed_at,"UI gateway lists exact tracked revision and timestamp");
check((await adminGateway.list(signal())).entries.some(x=>x.id===I1&&x.revision===11),"authorized admin sees same tracked trash revision");
check(!(await readerGateway.list(signal())).entries.some(x=>x.id===I1),"tracked trash listing excludes unauthorized reader");
check((await ownerGateway.restore({id:I1,kind:"item",trashedAt:trackedEntry.trashedAt},signal())).status==="not_available","missing revision cannot downgrade a tracked item to legacy restore");
check((await ownerGateway.restore({...trackedEntry,revision:10},signal())).status==="not_available","UI gateway rejects stale tracked revision");
check((await ownerGateway.restore({...trackedEntry,trashedAt:"2000-01-01T00:00:00Z"},signal())).status==="not_available","UI gateway rejects stale tracked timestamp");
for(const g of [memberGateway,readerGateway,outsideGateway]){
  check((await g.restore(trackedEntry,signal())).status==="not_available","journaled restoration independently denies unauthorized actor");
}
const restorationRace=await Promise.all([ownerGateway.restore(trackedEntry,signal()),adminGateway.restore(trackedEntry,signal())]);
check(restorationRace.filter(x=>x.status==="restored").length===1&&restorationRace.find(x=>x.status==="restored").revision===12,"only one concurrent UI tracked restoration succeeds");
check((await ownerGateway.restore(trackedEntry,signal())).status==="not_available","already restored tracked confirmation cannot replay");
check((await historyFor(a.client,I1)).length===12&&(await historyFor(a.client,I1))[11].changes[0].key==="item_restored","restoration adds exactly one journal event");
check((await list(a.client,"links")).some(x=>x.document_id===shared&&x.item_id===I1),"tracked restore revives original association");
await expectBytes(a.client,shared,sharedBytes,"tracked item restore preserves identical PDF bytes");

// The real read-only history adapter consumes the same journal as the
// restoration transaction; only a fixed end-user token is used for reads.
async function historyGatewayFor(user,extra={}){
  const session=ok(await user.client.auth.getSession(),"local history session").session;
  assert.ok(session?.access_token);
  return createLabItemHistoryGateway({api,anonKey:config.ANON_KEY,accessToken:session.access_token,expectedUserId:user.id,...extra});
}
const [ownerHistory,memberHistory,readerHistory,outsideHistory]=await Promise.all([a,b,c,d].map(u=>historyGatewayFor(u)));
const timeline=await ownerHistory.list(I1,signal());
const projected=projectHistoryPage(timeline.rows,I1,timeline.complete);
check(projected.complete&&projected.events.length===12&&projected.events[0].revision===12&&projected.events[0].changes[0].key==="item_restored","UI history gateway loads newest journaled restoration and all prior events");
check(projected.events[0].actorId===((await historyFor(a.client,I1))[11].actor_id),"history display projection preserves authenticated restoration actor");
check(!JSON.stringify(projected).includes("SYNTHETIC-PRIVATE-REFERENCE")&&!JSON.stringify(projected).includes(shared),"history projection does not expose private reference or document ID");
const partialHistory=await historyGatewayFor(a,{limit:3});
const partialTimeline=await partialHistory.list(I1,signal());
check(!partialTimeline.complete&&partialTimeline.rows.length===3&&partialTimeline.rows[0].revision===12,"UI history gateway indicates truncated newest-first history");
await assert.rejects(outsideHistory.list(I1,signal()));
check(true,"foreign household cannot obtain item history even with exact ID");
await assert.rejects(memberHistory.list(IP,signal()));
check(true,"history gateway refuses personal item from another account");
const zeroHistory=await ownerHistory.list(IP,signal());
check(zeroHistory.complete&&zeroHistory.rows.length===0,"zero revision is a verified empty history");
await assert.rejects(readerHistory.list(I2,signal()));
check(true,"untracked item is not presented as verified empty history");
const cancelledHistory=new AbortController();cancelledHistory.abort();
await assert.rejects(ownerHistory.list(I1,cancelledHistory.signal));
check(true,"history gateway rejects cancelled read");

// Additional isolated tracked item to exercise a stale confirmation across
// membership revocation without changing existing history test fixtures.
const revokedTrackedItem=randomUUID();
await insert("items",[{id:revokedTrackedItem,owner_id:b.id,household_id:H,name:"Objet membre suivi"}]);
await insert("warranty_records",[warrantySeed(revokedTrackedItem)]);
const beforeRevocationTrash=await trashItem(b,revokedTrackedItem,0,true,null);
assert.equal(beforeRevocationTrash?.revision,1);
const revokedTrackedEntry=(await memberGateway.list(signal())).entries.find(x=>x.id===revokedTrackedItem);
assert.ok(revokedTrackedEntry);
check(revokedTrackedEntry.revision===1&&(await memberHistory.list(revokedTrackedItem,signal())).rows.length===1,"current member reads own tracked trash and history");
await assert.rejects(readerHistory.list(revokedTrackedItem,signal()));
check(true,"reader cannot obtain tracked trashed item history");


// Explicit, byte-verified invoice reuse. A shared receipt for five items
// should remain one physical original, without linking across access scopes.
const duplicateGateway=user=>createLabDocumentReuse({api,client:user.client,service});
const duplicateOwner=duplicateGateway(a), duplicateMember=duplicateGateway(b), duplicateReader=duplicateGateway(c), duplicateOutside=duplicateGateway(d);
const additionalItems=Array.from({length:4},()=>randomUUID());
await insert("items",additionalItems.map((id,index)=>({id,owner_id:a.id,household_id:H,name:"Facture commune objet "+(index+2)})));
await insert("warranty_records",additionalItems.map(warrantySeed));
const candidate=await duplicateOwner.search(additionalItems[0],sharedBytes,signal());
check(candidate.complete&&candidate.matches.length===1&&candidate.matches[0].id===shared,"duplicate search finds identical original only in selected household");
check((await duplicateOutside.search(additionalItems[0],sharedBytes,signal())).matches.length===0,"foreign household cannot search target invoice");
check((await duplicateReader.search(additionalItems[0],sharedBytes,signal())).matches.length===0,"reader cannot search for reuse on another owner's object");
check((await duplicateMember.search(additionalItems[0],sharedBytes,signal())).matches.length===0,"member cannot request reuse on an object they cannot edit");
check((await duplicateOwner.search(IP,sharedBytes,signal())).matches.length===0,"personal search does not reveal same household bytes");
check((await duplicateOwner.search(additionalItems[0],personalBytes,signal())).matches.length===0,"household search excludes personal original");
check((await duplicateOwner.search(additionalItems[0],Buffer.alloc(0),signal())).complete===false,"empty input cannot produce a complete duplicate search");
const reuseArgs={itemId:additionalItems[0],revision:0,documentId:shared,bytes:sharedBytes,confirmed:true};
check(await duplicateOwner.reuse({...reuseArgs,confirmed:false},signal())===null,"reuse requires explicit confirmation");
check(await duplicateOwner.reuse({...reuseArgs,documentId:other},signal())===null,"exact same bytes in another household cannot be reused");
check(await duplicateOwner.reuse({...reuseArgs,bytes:personalBytes},signal())===null,"different bytes cannot be associated as an identical document");
check(await duplicateOwner.reuse({...reuseArgs,revision:99},signal())===null,"stale revision rejects reuse");
check((await historyFor(a.client,additionalItems[0])).length===0,"denied reuse attempts do not create history");
const beforeReuseRows=ok(await db("documents").select("id,byte_size"),"document count before reuse");
const beforeReuseFiles=ok(await files(service).list("documents",{limit:100}),"physical file count before reuse");
const reuseRace=await Promise.all([duplicateOwner.reuse(reuseArgs,signal()),duplicateOwner.reuse(reuseArgs,signal())]);
check(reuseRace.filter(Boolean).length===1,"concurrent reuse creates exactly one confirmed link");
check((await historyFor(a.client,additionalItems[0])).length===1,"reuse creates one transactional history event");
let avoidedBytes=reuseRace.find(Boolean).avoidedUploadBytes;
for(const itemId of additionalItems.slice(1)){
  const result=await duplicateOwner.reuse({...reuseArgs,itemId},signal());
  assert.equal(result?.id,shared);
  avoidedBytes+=result.avoidedUploadBytes;
}
const reusedLinks=(await list(a.client,"links")).filter(row=>row.document_id===shared);
check(reusedLinks.length===5&&new Set(reusedLinks.map(row=>row.item_id)).size===5,"one verified original is linked to five distinct objects");
const afterReuseRows=ok(await db("documents").select("id,byte_size"),"document count after reuse");
const afterReuseFiles=ok(await files(service).list("documents",{limit:100}),"physical file count after reuse");
check(afterReuseRows.length===beforeReuseRows.length&&afterReuseFiles.length===beforeReuseFiles.length,"five associations add no physical files or metadata copies");
check(avoidedBytes===4*sharedBytes.length,"four additional uploads are avoided with exact measured byte savings");
await expectBytes(a.client,shared,sharedBytes,"reused invoice remains byte-identical");
check(await duplicateOwner.reuse({...reuseArgs,revision:1},signal())===null,"already linked document does not add another history event");
const sameDocTrash=await setTrash(a.client,"documents",shared,"2000-01-01T00:00:00Z");
assert.equal(sameDocTrash.length,1);
check((await duplicateOwner.search(additionalItems[0],sharedBytes,signal())).matches.length===0,"trashed original excluded from reuse suggestions");
check(await duplicateOwner.reuse({...reuseArgs,revision:1},signal())===null,"stale suggestion cannot reuse a trashed original");
assert.equal((await setTrash(a.client,"documents",shared,null)).length,1);
await expectBytes(a.client,shared,sharedBytes,"restored reused invoice still has original bytes");
const revokedReuseArgs={itemId:IB,revision:memberAfter.revision,documentId:member,bytes:memberBytes,confirmed:true};

// Paid AI admission laboratory: provider callbacks are local stubs only.
// All caps and weights are synthetic, never production entitlements or money.
let simulatedPaidCalls=0;
const budgetRequest=(user,household,operation="extract",requestId=randomUUID(),payloadLength=100)=>({
  actorId:user.id,householdId:household,requestId,operation,payloadLength
});
const budgetReserve=user=>async req=>{
  const verified=ok(await user.client.auth.getUser(),"verify local AI actor").user;
  if(!verified?.id||verified.id!==req.actorId)return {status:"denied"};
  return ok(await rpc(service,"reserve_ai_budget",{
    p_actor:verified.id,p_household:req.householdId,p_request:req.requestId,
    p_operation:req.operation,p_payload:req.payloadLength
  }),"reserve synthetic AI budget");
};
const simulatedBudgetCall=(user,req,provider=async()=>{simulatedPaidCalls++;return "simulated";})=>
  runWithReceiptBudget(req,budgetReserve(user),provider,signal());
check((await simulatedBudgetCall(a,budgetRequest(a,H))).status==="denied"&&simulatedPaidCalls===0,"missing budget configuration fails closed before provider call");
await insert("ai_budget_policy",[{singleton:true,enabled:true,account_daily:6,account_monthly:12,household_daily:9,household_monthly:18,global_daily:12,global_monthly:30}]);
await insert("ai_budget_operations",[
  {operation:"extract",enabled:true,units:2,max_payload:8000000},
  {operation:"summary",enabled:true,units:1,max_payload:24000},
  {operation:"pilot",enabled:true,units:4,max_payload:8000000},
  {operation:"photo",enabled:true,units:3,max_payload:2048}
]);
await insert("ai_budget_accounts",[a,b,c,d,e].map(u=>({user_id:u.id,consent:u.id!==c.id,pilot_enabled:u.id===a.id})));
await insert("ai_budget_plans",[{household_id:H,plan:"famille"},{household_id:K,plan:"gratuit"}]);
const forgedBudget=await rpc(b.client,"reserve_ai_budget",{p_actor:a.id,p_household:H,p_request:randomUUID(),p_operation:"extract",p_payload:100});
check(forgedBudget.error!==null,"direct client cannot reserve privileged quota or forge actor");
check((await table(a.client,"ai_budget_reservations").select("*")).error!==null,"client cannot read private budget ledger");
check((await table(a.client,"ai_budget_policy").update({global_daily:999999}).eq("singleton",true)).error!==null,"client cannot alter budget limits");
check((await simulatedBudgetCall(c,budgetRequest(c,H))).status==="denied","missing consent denies paid call");
check((await simulatedBudgetCall(d,budgetRequest(d,K))).status==="denied","synthetic free plan denies ordinary paid call");
check((await simulatedBudgetCall(d,budgetRequest(d,H))).status==="denied","foreign household cannot consume another plan");
check((await simulatedBudgetCall(a,budgetRequest(a,H,"summary",randomUUID(),24001))).status==="denied","oversized summary payload denied before provider call");
check((await simulatedBudgetCall(e,budgetRequest(e,null,"pilot"))).status==="denied","pilot requires separate trusted entitlement");
check(simulatedPaidCalls===0,"all initial refused requests avoid provider execution");
// An actual separate authenticated session of the same synthetic user.
const deviceClient=createClient(api,config.ANON_KEY,opts);
const deviceSigned=ok(await deviceClient.auth.signInWithPassword({email:a.email,password:a.password}),"second synthetic device session");
const firstSession=ok(await a.client.auth.getSession(),"first synthetic session").session;
check(deviceSigned.user.id===a.id&&deviceSigned.session.access_token!==firstSession.access_token,"same account has independent authenticated device sessions");
const aDevice={id:a.id,client:deviceClient};
const concurrentRequests=Array.from({length:8},(_,i)=>({user:i%2?aDevice:a,req:budgetRequest(a,H)}));
const concurrentResults=await Promise.all(concurrentRequests.map(x=>simulatedBudgetCall(x.user,x.req)));
check(concurrentResults.filter(x=>x.status==="completed").length===3&&simulatedPaidCalls===3,"concurrent devices cannot exceed account daily allowance");
const winningRequest=concurrentRequests[concurrentResults.findIndex(x=>x.status==="completed")].req;
check((await simulatedBudgetCall(aDevice,winningRequest)).status==="denied"&&simulatedPaidCalls===3,"same reservation ID is not a second permission to call");
const familyRequests=Array.from({length:8},(_,i)=>i%2?b:e);
const familyResults=await Promise.all(familyRequests.map(u=>simulatedBudgetCall(u,budgetRequest(u,H,"summary"))));
check(familyResults.filter(x=>x.status==="completed").length===3&&simulatedPaidCalls===6,"all members share a single household daily allowance across operations");
ok(await db("ai_budget_plans").update({plan:"solo"}).eq("household_id",K),"synthetic paid plan");
const globalResults=await Promise.all(Array.from({length:4},()=>simulatedBudgetCall(d,budgetRequest(d,K))));
check(globalResults.filter(x=>x.status==="completed").length===1,"other household has only remaining global capacity");
check((await simulatedBudgetCall(d,budgetRequest(d,K,"summary"))).status==="completed","last remaining admission unit can be reserved");
check((await simulatedBudgetCall(e,budgetRequest(e,H,"summary"))).status==="denied","full shared and global capacity refuses further calls");
let budgetRows=ok(await db("ai_budget_reservations").select("*"),"read private synthetic ledger");
check(budgetRows.length===8&&budgetRows.reduce((n,r)=>n+r.units,0)===12&&simulatedPaidCalls===8,"transactional ledger never overspends global daily cap");
// Policy changes below are test fixtures, not a way to reset spent counters.
ok(await db("ai_budget_policy").update({account_daily:12,account_monthly:12,household_daily:18,household_monthly:18,global_daily:30,global_monthly:30}).eq("singleton",true),"raise synthetic caps");
const pilotRequest=budgetRequest(a,null,"pilot");
check((await simulatedBudgetCall(a,pilotRequest)).status==="completed","explicitly entitled pilot uses same account and global budget");
const uncertain=budgetRequest(a,H);
const failure=await simulatedBudgetCall(a,uncertain,async()=>{simulatedPaidCalls++;throw Error("simulated provider timeout");});
check(failure.status==="uncertain","provider failure after reservation is uncertain, not refunded");
const callsAfterFailure=simulatedPaidCalls;
check((await simulatedBudgetCall(aDevice,uncertain)).status==="denied"&&simulatedPaidCalls===callsAfterFailure,"lost provider response cannot trigger an automatic replay");
check((await simulatedBudgetCall(a,budgetRequest(a,H,"summary"))).status==="denied","pilot and uncertain attempts count toward account allowance");
budgetRows=ok(await db("ai_budget_reservations").select("*"),"inspect synthetic ledger after timeout");
check(budgetRows.some(r=>r.request_id===uncertain.requestId)&&budgetRows.filter(r=>r.actor_id===a.id).reduce((n,r)=>n+r.units,0)===12,"failed paid attempt remains conservatively charged in ledger");
// Test a separate prior day of this UTC month, when one exists. Dates and
// month keys must be consistent; old months never count toward current caps.
const serverDay=budgetRows[0].budget_day;
const serverMonth=budgetRows[0].budget_month;
const previousMonthDay=new Date(Date.parse(serverMonth+"T00:00:00Z")-86400000).toISOString().slice(0,10);
const previousMonth=previousMonthDay.slice(0,7)+"-01";
await insert("ai_budget_reservations",[{request_id:randomUUID(),actor_id:d.id,household_id:K,operation:"summary",units:100,reserved_at:previousMonthDay+"T12:00:00Z",budget_day:previousMonthDay,budget_month:previousMonth}]);
check((await simulatedBudgetCall(d,budgetRequest(d,K,"summary"))).status==="completed","previous UTC month does not consume current monthly allowance");
if(serverDay!==serverMonth){
  const yesterday=new Date(Date.parse(serverDay+"T00:00:00Z")-86400000).toISOString().slice(0,10);
  const remainingForD=12-(ok(await db("ai_budget_reservations").select("units").eq("actor_id",d.id).eq("budget_month",serverMonth),"sum synthetic actor month").reduce((n,r)=>n+r.units,0));
  assert.ok(remainingForD>0);
  await insert("ai_budget_reservations",[{request_id:randomUUID(),actor_id:d.id,household_id:K,operation:"summary",units:remainingForD,reserved_at:yesterday+"T12:00:00Z",budget_day:yesterday,budget_month:serverMonth}]);
  check((await simulatedBudgetCall(d,budgetRequest(d,K,"summary"))).status==="denied","earlier UTC day still consumes current month budget");
}else{console.log("Monthly carryover scenario skipped on first UTC day");}
ok(await db("ai_budget_policy").update({enabled:false}).eq("singleton",true),"disable synthetic budget");
check((await simulatedBudgetCall(e,budgetRequest(e,H,"summary"))).status==="denied","global kill switch stops all remote admission");
ok(await db("ai_budget_policy").update({enabled:true,account_daily:100,account_monthly:100,household_daily:100,household_monthly:100,global_daily:100,global_monthly:100}).eq("singleton",true),"enable high synthetic caps for permission checks");
ok(await db("ai_budget_accounts").update({consent:false}).eq("user_id",e.id),"withdraw synthetic consent");
check((await simulatedBudgetCall(e,budgetRequest(e,H,"summary"))).status==="denied","withdrawn consent blocks new reservations despite remaining capacity");
// Exercise the fourth paid path against the same ledger, not its own cap.
const beforePhotoCalls=simulatedPaidCalls;
check((await simulatedBudgetCall(a,budgetRequest(a,null,"photo"))).status==="denied","receipt pilot access alone cannot authorize paid photo searches");
ok(await db("ai_budget_accounts").update({photo_enabled:true}).eq("user_id",a.id),"synthetic photo entitlement");
check((await simulatedBudgetCall(a,budgetRequest(a,null,"photo",randomUUID(),2049))).status==="denied","oversized photo query denied");
check((await simulatedBudgetCall(a,budgetRequest(a,H,"photo"))).status==="denied","photo pilot cannot bypass its separate account scope");
check((await simulatedBudgetCall(e,budgetRequest(e,null,"photo"))).status==="denied","photo pilot rejects account without permission and consent");
check(simulatedPaidCalls===beforePhotoCalls,"denied photo requests avoid any provider call");
const photoBase=(ok(await db("ai_budget_reservations").select("units").eq("actor_id",a.id).eq("budget_month",serverMonth),"sum account before photo")).reduce((n,r)=>n+r.units,0);
const globalPhotoBase=(ok(await db("ai_budget_reservations").select("units").eq("budget_month",serverMonth),"sum global before photo")).reduce((n,r)=>n+r.units,0);
assert.equal(photoBase,12);
ok(await db("ai_budget_policy").update({account_daily:photoBase+3,account_monthly:photoBase+3,global_daily:globalPhotoBase+3,global_monthly:globalPhotoBase+3}).eq("singleton",true),"shared synthetic photo headroom");
const photoReq=budgetRequest(a,null,"photo");
const photoRace=await Promise.all([simulatedBudgetCall(a,photoReq),simulatedBudgetCall(aDevice,photoReq)]);
check(photoRace.filter(x=>x.status==="completed").length===1,"two devices cannot consume one photo reservation twice");
check((await simulatedBudgetCall(a,budgetRequest(a,null,"pilot"))).status==="denied","photo reservation consumes receipt pilot account capacity");
check((await simulatedBudgetCall(a,budgetRequest(a,H,"extract"))).status==="denied","photo reservation consumes extraction account capacity");
check((await simulatedBudgetCall(b,budgetRequest(b,H,"summary"))).status==="denied","photo reservation also consumes global summary capacity");
const afterPhotoRows=ok(await db("ai_budget_reservations").select("*").eq("budget_month",serverMonth),"verify shared photo ledger");
check(afterPhotoRows.filter(r=>r.request_id===photoReq.requestId&&r.operation==="photo"&&r.units===3).length===1&&afterPhotoRows.reduce((n,r)=>n+r.units,0)===globalPhotoBase+3,"photo units recorded exactly once in common ledger");
ok(await db("ai_budget_policy").update({account_daily:100,account_monthly:100,global_daily:100,global_monthly:100}).eq("singleton",true),"restore synthetic headroom");
ok(await db("ai_budget_operations").update({enabled:false}).eq("operation","photo"),"disable photo operation");
check((await simulatedBudgetCall(a,budgetRequest(a,null,"photo"))).status==="denied","photo operation can be stopped independently");
ok(await db("ai_budget_operations").update({enabled:true}).eq("operation","photo"),"enable photo operation");
check((await simulatedBudgetCall(a,budgetRequest(a,H,"summary"))).status==="completed","photo-only stop does not disable ordinary summaries");

const priorMemberBudgetRequest=budgetRequest(b,H,"summary");

ok(await db("members").delete().eq("household_id",H).eq("user_id",b.id),"remove member fixture");
check((await memberGateway.restore(revokedTrackedEntry,signal())).status==="not_available","revoked member cannot restore tracked item from old UI confirmation");
await assert.rejects(memberHistory.list(revokedTrackedItem,signal()));
check(true,"revoked member cannot reload previously accessible tracked history");
check((await ownerGateway.restore(revokedTrackedEntry,signal())).status==="restored","current owner restores tracked former member item");
const restoredFormerMemberHistory=await ownerHistory.list(revokedTrackedItem,signal());
check(restoredFormerMemberHistory.rows.length===2&&restoredFormerMemberHistory.rows[0].actor_id===a.id,"former member item journal confirms restoration by current owner");

check((await simulatedBudgetCall(b,priorMemberBudgetRequest)).status==="denied","removed member cannot spend household budget with old JWT");

check((await duplicateMember.search(IB,memberBytes,signal())).matches.length===0,"revoked member loses duplicate search access");
check(await duplicateMember.reuse(revokedReuseArgs,signal())===null,"revoked member cannot confirm reuse from prior scope");

check(await fields(b,IB,memberAfter.revision,{price:10})===null,"removed member cannot mutate item fields using previous session");
check(await linkChange(b,IB,memberAfter.revision,member,true)===null,"removed member cannot attach documents");

check((await saveCommercialChanges(termsGateway(b),memberAfter,{store:sixMonths},signal())).status==="conflict","membership revocation denies warranty mutation using old JWT");
check((await historyFor(b.client,IB)).length===0,"revoked member loses history access");
check((await historyFor(a.client,IB)).length===1,"revoked attempt adds no history and keeps previous event");

check((await memberGateway.restore(memberEntry,signal())).status==="not_available","UI gateway rechecks membership after removal");
check((await memberGateway.list(signal())).entries.length===0,"UI gateway old JWT cannot list revoked household trash");
check((await ownerGateway.restore(memberEntry,signal())).status==="restored","current owner can restore formerly shared member document");

check(!(await recoverExisting(revokedId,revokedToken,revokedBytes)),"member removed before publication cannot publish reserved original");
check((await list(a.client,"library",revokedId)).length===0,"revoked import does not enter household library");
await denyBytes(b.client,revokedId,"removed member cannot download pending original");
await expectBytes(service,revokedId,revokedBytes,"revoked import remains quarantined intact");
check(ok(await rpc(service,"claim_upload",claimArgs(randomUUID(),randomUUID(),b.id,H,revokedBytes)),"removed member reservation")===false,"removed member cannot reserve another household import");

await denyBytes(b.client,shared,"removed member loses byte access using same JWT");
await denyBytes(b.client,member,"removed member loses shared original even if uploader");
const removedSigned=await files(b.client).createSignedUrl("documents/"+racingId,30);
check(removedSigned.error!==null,"removed member cannot mint a new signed download URL using old JWT");
await denyBytes(b.client,racingId,"removed member loses access to concurrently restored original");
check((await list(b.client,"library")).length===0,"removed member loses shared metadata");
await expectBytes(a.client,member,memberBytes,"owner can still retrieve member's previously shared original");

const all=ok(await db("documents").select("id,byte_size,sha256"),"verify all metadata");
check(all.length===7,"all seven published original records preserved");
for(const doc of all) {
  const original=await readOriginal(service,doc.id);
  assert.ok(original && original.length===doc.byte_size && hash(original)===doc.sha256,"original integrity after scenarios");
}
check(true,"SHA-256 and exact sizes verified for every stored original");
// Frozen legacy source rehearsal. Only local synthetic files. All original
// bytes remain at their source. No source path, provenance or approval is
// inferred from a filename or furnished by a browser.
const legacyBucket="mg-legacy-copy-lab";
ok(await service.storage.createBucket(legacyBucket,{public:false,fileSizeLimit:"8MB",allowedMimeTypes:["application/pdf"]}),"create frozen private legacy fixture bucket");
const legacy=service.storage.from(legacyBucket);
const copyAdapter=user=>createLabLegacyCopy({api,client:user.client,service});
const ownerCopy=copyAdapter(a), adminCopy=copyAdapter(e), outsideCopy=copyAdapter(d), memberCopy=copyAdapter(b);
const copyTarget=randomUUID(), trashedCopyTarget=randomUUID();
await insert("items",[
  {id:copyTarget,owner_id:a.id,household_id:H,name:"Source fictive vérifiée"},
  {id:trashedCopyTarget,owner_id:a.id,household_id:H,name:"Cible fictive modifiée"}
]);
await insert("warranty_records",[warrantySeed(copyTarget),warrantySeed(trashedCopyTarget)]);
async function legacyFixture(bytes,{approved=true,itemId=null,revision=null,expected=bytes}={}){
  const sourceKey="originals/"+randomUUID()+".pdf";
  ok(await legacy.upload(sourceKey,bytes,{contentType:"application/pdf",upsert:false}),"store synthetic legacy original");
  const m={id:randomUUID(),source_key:sourceKey,document_id:randomUUID(),owner_id:a.id,household_id:H,
    original_name:"facture-fictive.pdf",byte_size:expected.length,sha256:hash(expected),evidence_id:randomUUID(),approved,
    item_id:itemId,item_revision:revision};
  await insert("legacy_copy_manifest",[m]);
  return m;
}
const copiedBytes=await pdf("reprise source");
const good=await legacyFixture(copiedBytes,{itemId:copyTarget,revision:0});
const refused=await legacyFixture(copiedBytes,{approved:false});
const changedSource=await legacyFixture(personalBytes,{expected:copiedBytes});
const staleTarget=await legacyFixture(copiedBytes,{itemId:trashedCopyTarget,revision:0});
const conflictingTarget=await legacyFixture(copiedBytes);
const copyArgs=(m,token=randomUUID(),confirmed=true)=>({manifestId:m.id,token,confirmed});
const goodArgs=copyArgs(good);
check((await table(a.client,"legacy_copy_manifest").select("*")).error!==null,"legacy source manifest not readable by end users");
check((await table(a.client,"legacy_copy_receipts").select("*")).error!==null,"legacy copy receipt ledger not readable by end users");
check((await rpc(a.client,"claim_legacy_copy",{p_actor:a.id,p_manifest:good.id,p_token:goodArgs.token})).error!==null,"client cannot claim privileged legacy copy");
check((await a.client.storage.from(legacyBucket).download(good.source_key)).error!==null,"frozen source not exposed through direct user access");
check((await ownerCopy.copy({...goodArgs,confirmed:false},signal())).status==="denied","copy requires explicit confirmation");
check((await ownerCopy.copy(copyArgs(refused),signal())).status==="denied","unapproved source cannot be copied despite identical bytes");
check((await outsideCopy.copy(goodArgs,signal())).status==="denied"&&(await memberCopy.copy(goodArgs,signal())).status==="denied","foreign and revoked users cannot claim approved source");
check((await ownerCopy.copy(copyArgs({id:randomUUID()}),signal())).status==="denied","unknown source cannot be attributed by request");
const raceArgs=copyArgs(good);
const copying=await Promise.all([
  ownerCopy.copy({...goodArgs,interruptAfterCopy:true},signal()),
  adminCopy.copy({...raceArgs,interruptAfterCopy:true},signal())
]);
check(copying.filter(x=>x.status==="interrupted").length===1&&copying.filter(x=>x.status==="denied").length===1,"one actor and token reserve a source even with concurrent requests");
const winnerIsOwner=copying[0].status==="interrupted";
const winningAdapter=winnerIsOwner?ownerCopy:adminCopy;
const winningArgs=winnerIsOwner?goodArgs:raceArgs;
check((await list(a.client,"library",good.document_id)).length===0,"interrupted copy is invisible until verified publication");
await denyBytes(a.client,good.document_id,"unpublished destination remains private");
const resumedCopy=await winningAdapter.copy(winningArgs,signal());
check(resumedCopy.status==="published"&&resumedCopy.outcome==="linked"&&resumedCopy.documentId===good.document_id,"interrupted copy resumes and publishes the approved current association");
await expectBytes(a.client,good.document_id,copiedBytes,"published migration copy is byte-identical");
check((await historyFor(a.client,copyTarget)).length===1&&(await list(a.client,"links")).some(x=>x.item_id===copyTarget&&x.document_id===good.document_id),"copy publication and current link journal committed together");
check((await winningAdapter.copy(winningArgs,signal())).status==="published"&&(await historyFor(a.client,copyTarget)).length===1,"replaying successful copy does not duplicate association or history");
check((await ownerCopy.copy(copyArgs(good),signal())).status==="denied","same source cannot acquire another reservation");
check((await ownerCopy.copy(copyArgs(changedSource),signal())).status==="quarantined"&&(await list(a.client,"library",changedSource.document_id)).length===0,"source bytes that no longer match approval are quarantined");
const staleArgs=copyArgs(staleTarget);
check((await ownerCopy.copy({...staleArgs,interruptAfterCopy:true},signal())).status==="interrupted","copy can pause before publication");
const trashedDuringCopy=await trashItem(a,trashedCopyTarget,0,true,null);
assert.equal(trashedDuringCopy?.revision,1);
const staleOutcome=await ownerCopy.copy(staleArgs,signal());
check(staleOutcome.status==="published"&&staleOutcome.outcome==="independent","explicitly approved original remains independent when item is trashed during copy");
check(!(await list(a.client,"links")).some(x=>x.document_id===staleTarget.document_id),"outdated target is not linked or silently reassigned");
await expectBytes(a.client,staleTarget.document_id,copiedBytes,"independent invoice accessible after target trash");
check((await trashItem(a,trashedCopyTarget,1,false,trashedDuringCopy.trashed_at))?.revision===2,"target can be restored separately");
check((await ownerCopy.copy(staleArgs,signal())).outcome==="independent"&&!(await list(a.client,"links")).some(x=>x.document_id===staleTarget.document_id),"replay cannot silently link restored target");
ok(await files(service).upload("documents/"+conflictingTarget.document_id,personalBytes,{contentType:"application/pdf",upsert:false}),"fixture conflicting destination");
check((await ownerCopy.copy(copyArgs(conflictingTarget),signal())).status==="quarantined","existing nonmatching destination is not overwritten or published");
await expectBytes(service,conflictingTarget.document_id,personalBytes,"conflicting destination bytes remain intact");
check((await list(a.client,"library",conflictingTarget.document_id)).length===0,"unverified conflicting destination stays invisible");
await denyBytes(d.client,good.document_id,"foreign household cannot download migrated original");
const copyRows=ok(await db("legacy_copy_receipts").select("*"),"inspect private copy ledger");
check(copyRows.filter(x=>x.published_at!==null).length===2,"only approved verified copy destinations published");
check((await db("legacy_copy_manifest").update({approved:true}).eq("id",refused.id)).error!==null,"copy worker cannot rewrite prior approval");
const legacyFiles=ok(await legacy.list("originals",{limit:100}),"frozen source file inventory");
check(legacyFiles.length===5,"all five frozen source originals remain present");
for(const [m,expected] of [[good,copiedBytes],[refused,copiedBytes],[changedSource,personalBytes],[staleTarget,copiedBytes],[conflictingTarget,copiedBytes]]){
  const original=ok(await legacy.download(m.source_key),"verify retained legacy source");
  assert.ok(Buffer.from(await original.arrayBuffer()).equals(expected));
}
check(true,"every frozen source remains byte-identical after migration rehearsal");
const finalCopies=ok(await db("documents").select("id,byte_size,sha256"),"all published originals after copy");
check(finalCopies.length===9,"original seven plus two explicitly approved copies, no extra records");
for(const doc of finalCopies){
  const original=await readOriginal(service,doc.id);
  assert.ok(original&&original.length===doc.byte_size&&hash(original)===doc.sha256);
}
check(true,"all published originals retain verified size and SHA-256 after copy");


// New original import: exact target revision, no orphaned link on a race,
// and no independent publication unless the user approved it in advance.
const newUpload=user=>createLabOriginalUpload({api,client:user.client,service});
const uploadOwner=newUpload(a),uploadAdmin=newUpload(e),uploadOutside=newUpload(d),uploadRemoved=newUpload(b);
const targetFresh=randomUUID(),targetFallback=randomUUID(),targetPending=randomUUID(),targetRace=randomUUID(),targetPersonal=randomUUID();
await insert("items",[
  ...[targetFresh,targetFallback,targetPending,targetRace].map(id=>({id,owner_id:a.id,household_id:H,name:"Nouvel import fictif"})),
  {id:targetPersonal,owner_id:a.id,household_id:null,name:"Nouvel import personnel"}
]);
await insert("warranty_records",[targetFresh,targetFallback,targetPending,targetRace,targetPersonal].map(warrantySeed));
const newBytes=await pdf("nouvel original");
const uploadArgs=(itemId,revision=0,allowIndependent=false)=>({id:randomUUID(),token:randomUUID(),householdId:H,itemId,revision,allowIndependent,confirmed:true,name:"nouvelle-facture.pdf",bytes:newBytes});
const freshArgs=uploadArgs(targetFresh);
const claimNewArgs={p_actor:a.id,p_id:freshArgs.id,p_token:freshArgs.token,p_household:H,p_name:freshArgs.name,p_size:newBytes.length,p_hash:hash(newBytes),p_item:targetFresh,p_revision:0,p_allow_independent:false};
check((await rpc(a.client,"claim_upload_v2",claimNewArgs)).error!==null,"client cannot claim new trusted import");
check((await rpc(a.client,"finish_upload_v2",{p_actor:a.id,p_id:freshArgs.id,p_token:freshArgs.token,p_size:newBytes.length,p_hash:hash(newBytes)})).error!==null,"client cannot publish new trusted import");
check((await uploadOwner.importOriginal({...freshArgs,confirmed:false},signal())).status==="denied","new original requires explicit confirmation");
check((await uploadOutside.importOriginal(freshArgs,signal())).status==="denied"&&(await uploadRemoved.importOriginal(freshArgs,signal())).status==="denied","foreign and revoked users cannot reserve new household import");
check((await uploadOwner.importOriginal({...freshArgs,itemId:targetPersonal},signal())).status==="denied","new upload cannot cross personal and household scopes");
check((await uploadOwner.importOriginal({...freshArgs,revision:99},signal())).status==="denied","new reservation refuses stale initial revision");
check((await uploadOwner.importOriginal({...freshArgs,bytes:Buffer.from("not pdf")},signal())).status==="denied","non-PDF synthetic input rejected");
check((await uploadOwner.importOriginal({...freshArgs,id:refused.document_id},signal())).status==="denied","new upload cannot claim a frozen-source destination even if copy is unapproved");
check(ok(await rpc(service,"claim_upload",claimArgs(refused.document_id,randomUUID(),a.id,H,newBytes)),"classic claim frozen destination")===false,"classic protocol also respects frozen-source destination");
const firstUpload=await uploadOwner.importOriginal({...freshArgs,interruptAfterUpload:true},signal());
check(firstUpload.status==="interrupted"&&(await list(a.client,"library",freshArgs.id)).length===0,"new original remains invisible before atomic publication");
await denyBytes(a.client,freshArgs.id,"unpublished new original bytes remain private");
check(ok(await rpc(service,"publish_upload",{p_id:freshArgs.id,p_token:freshArgs.token,p_size:newBytes.length,p_hash:hash(newBytes)}),"legacy publish attempt")===false,"classic publication cannot bypass new intent protocol");
check((await uploadAdmin.importOriginal({...freshArgs,token:randomUUID()},signal())).status==="denied","different actor cannot take over reserved upload");
check((await uploadOwner.importOriginal({...freshArgs,allowIndependent:true},signal())).status==="denied","same token cannot alter initial fallback approval");
check((await db("upload_intents").update({target_revision:9}).eq("id",freshArgs.id)).error!==null,"trusted worker cannot rewrite target revision");
const freshResult=await uploadOwner.importOriginal(freshArgs,signal());
check(freshResult.status==="published"&&freshResult.outcome==="linked"&&freshResult.linkedRevision===1,"new import resumes and links at exact revision");
await expectBytes(a.client,freshArgs.id,newBytes,"newly linked original is byte-identical");
check((await historyFor(a.client,targetFresh)).length===1&&(await list(a.client,"links")).some(x=>x.item_id===targetFresh&&x.document_id===freshArgs.id),"new original publication and link history commit together");
check((await uploadOwner.importOriginal(freshArgs,signal())).status==="published"&&(await historyFor(a.client,targetFresh)).length===1,"new upload replay does not duplicate original link or history");

const fallbackArgs=uploadArgs(targetFallback,0,true);
assert.equal((await uploadOwner.importOriginal({...fallbackArgs,interruptAfterUpload:true},signal())).status,"interrupted");
const fallbackTrash=await trashItem(a,targetFallback,0,true,null);
assert.equal(fallbackTrash?.revision,1);
const fallback=await uploadOwner.importOriginal(fallbackArgs,signal());
check(fallback.status==="published"&&fallback.outcome==="independent"&&fallback.linkedRevision===null,"approved fallback preserves new invoice independently if target is trashed");
check(!(await list(a.client,"links")).some(x=>x.document_id===fallbackArgs.id),"stale target never receives an implicit link");
await expectBytes(a.client,fallbackArgs.id,newBytes,"independent fallback preserves uploaded bytes");
assert.equal((await trashItem(a,targetFallback,1,false,fallbackTrash.trashed_at))?.revision,2);
check((await uploadOwner.importOriginal(fallbackArgs,signal())).outcome==="independent"&&!(await list(a.client,"links")).some(x=>x.document_id===fallbackArgs.id),"restoring target does not silently change past upload outcome");

const pendingArgs=uploadArgs(targetPending);
assert.equal((await uploadOwner.importOriginal({...pendingArgs,interruptAfterUpload:true},signal())).status,"interrupted");
assert.equal((await fields(a,targetPending,0,{price:15}))?.revision,1);
const pendingUploadResult=await uploadOwner.importOriginal(pendingArgs,signal());
check(pendingUploadResult.status==="needs_review"&&(await list(a.client,"library",pendingArgs.id)).length===0,"changed target without fallback approval remains pending for review");
await expectBytes(service,pendingArgs.id,newBytes,"pending original is preserved intact");
await denyBytes(a.client,pendingArgs.id,"unconfirmed pending original is not exposed");
check((await uploadOwner.importOriginal({...pendingArgs,revision:1},signal())).status==="denied","resume cannot rewrite confirmed target revision");
check((await historyFor(a.client,targetPending)).length===1,"pending import creates no extra item history");

const raceUpload=uploadArgs(targetRace,0,true);
assert.equal((await uploadOwner.importOriginal({...raceUpload,interruptAfterUpload:true},signal())).status,"interrupted");
const racingResults=await Promise.all([uploadOwner.importOriginal(raceUpload,signal()),trashItem(a,targetRace,0,true,null)]);
const racingUpload=racingResults[0],racingTrash=racingResults[1];
check(racingUpload.status==="published"&&((racingUpload.outcome==="linked"&&racingTrash===null)||(racingUpload.outcome==="independent"&&racingTrash?.revision===1)),"concurrent upload and trash are serialized on the item revision");
await expectBytes(a.client,raceUpload.id,newBytes,"original survives both valid race outcomes");
if(racingUpload.outcome==="linked"){
  const next=await trashItem(a,targetRace,1,true,null);
  assert.equal(next?.revision,2);
}
await expectBytes(a.client,raceUpload.id,newBytes,"subsequent item trash preserves independent original");

const independentArgs={...uploadArgs(null,null,true),householdId:null};
const independent=await uploadOwner.importOriginal(independentArgs,signal());
check(independent.status==="published"&&independent.outcome==="independent","explicit personal library import needs no item");
await denyBytes(e.client,independentArgs.id,"household admin cannot read a personal uploaded original");

const revokeUpload=uploadArgs(null,null,true);
revokeUpload.householdId=K;
const revokeAdapter=newUpload(d);
assert.equal((await revokeAdapter.importOriginal({...revokeUpload,interruptAfterUpload:true},signal())).status,"interrupted");
ok(await db("members").delete().eq("household_id",K).eq("user_id",d.id),"revoke synthetic uploader");
check((await revokeAdapter.importOriginal(revokeUpload,signal())).status==="denied"&&(await list(d.client,"library",revokeUpload.id)).length===0,"membership revoked during transfer blocks publication");
await expectBytes(service,revokeUpload.id,newBytes,"revoked upload remains quarantined intact");
const finalNewDocs=ok(await db("documents").select("id,byte_size,sha256"),"final original integrity");
check(finalNewDocs.length===13,"four additional approved new documents published, pending and revoked bytes remain unregistered");
for(const row of finalNewDocs){
  const stored=await readOriginal(service,row.id);
  assert.ok(stored&&stored.length===row.byte_size&&hash(stored)===row.sha256);
}
check(true,"every published original remains intact after upload and trash races");


// Synthetic actual PNG, not a renamed PDF. Preserve source bytes and type.
const photoBytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=","base64");
const photoTarget=randomUUID();
await insert("items",[{id:photoTarget,owner_id:a.id,household_id:H,name:"Photo fictive"}]);
await insert("warranty_records",[warrantySeed(photoTarget)]);
const photoArgs={...uploadArgs(photoTarget),name:"ticket.png",bytes:photoBytes,declaredType:"image/png"};
check((await uploadOwner.importOriginal({...photoArgs,name:"ticket.pdf"},signal())).status==="denied","image cannot be passed as a renamed PDF");
check((await uploadOwner.importOriginal({...photoArgs,declaredType:"image/jpeg"},signal())).status==="denied","declared MIME cannot override original signature");
check((await uploadOwner.importOriginal({...photoArgs,bytes:Buffer.from(photoBytes.subarray(0,20))},signal())).status==="denied","truncated image header rejected");
check((await uploadOwner.importOriginal({...photoArgs,interruptAfterUpload:true},signal())).status==="interrupted","photo upload can pause before verified publication");
check((await list(a.client,"library",photoArgs.id)).length===0,"pending image stays private");
const importPanelGateway=createLabOriginalImportPanelGateway({api,client:a.client,service});
const imageOutcome=await importPanelGateway.submit({
  id:photoArgs.id,token:photoArgs.token,householdId:photoArgs.householdId,itemId:photoArgs.itemId,
  revision:photoArgs.revision,allowIndependent:photoArgs.allowIndependent,confirmed:true,
  file:new File([photoBytes],photoArgs.name,{type:"image/png"})
},signal());
check(imageOutcome.status==="published"&&imageOutcome.outcome==="linked"&&imageOutcome.linkedRevision===1,"original photo uses same revision-aware publication");
const imageRecord=(await list(a.client,"library",photoArgs.id))[0];
check(imageRecord?.media_type==="image/png"&&imageRecord.sha256===hash(photoBytes)&&imageRecord.byte_size===photoBytes.length,"trusted original image type and fingerprint persisted");
await expectBytes(a.client,photoArgs.id,photoBytes,"stored image retains exact source bytes");
await denyBytes(d.client,photoArgs.id,"foreign account cannot download new photo");
check((await uploadOwner.importOriginal({...photoArgs,name:"renamed.png"},signal())).status==="denied","resume cannot rewrite original image metadata");

// OCR is deliberately a separate derivative, not a document row or file.
const ocrAdapter=user=>createLabOriginalOcr({api,client:user.client,service});
const ownerOcr=ocrAdapter(a),adminOcr=ocrAdapter(e),readerOcr=ocrAdapter(c),foreignOcr=ocrAdapter(d);
const ocrArgs={documentId:photoArgs.id,confirmed:true,text:"TICKET FICTIF\nTOTAL 12,00 EUR"};
const originalCount=ok(await db("documents").select("id"),"originals before OCR").length;
check((await ownerOcr.attach({...ocrArgs,confirmed:false},signal())).status==="denied","derived text requires explicit confirmation");
check((await ownerOcr.attach({...ocrArgs,text:"é".repeat(12001)},signal())).status==="denied","OCR input bounded in UTF-8 bytes");
check((await ownerOcr.attach({...ocrArgs,documentId:pendingArgs.id},signal())).status==="denied","pending original cannot acquire a visible OCR derivative");
check((await foreignOcr.attach(ocrArgs,signal())).status==="denied"&&(await readerOcr.attach(ocrArgs,signal())).status==="denied","foreign and read-only accounts cannot attach OCR");
check((await rpc(a.client,"save_document_ocr",{p_actor:a.id,p_document:photoArgs.id,p_hash:hash(photoBytes),p_body:"fictif"})).error!==null,"client cannot bypass trusted OCR attachment");
check(ok(await rpc(service,"save_document_ocr",{p_actor:a.id,p_document:photoArgs.id,p_hash:hash(newBytes),p_body:"fictif"}),"wrong OCR original hash")===null,"OCR must refer to exact source fingerprint");
const ocrRace=await Promise.all([ownerOcr.attach(ocrArgs,signal()),adminOcr.attach(ocrArgs,signal())]);
check(ocrRace.every(x=>x.status==="stored"),"concurrent identical OCR attachments are idempotent");
check((await list(a.client,"document_ocr")).length===1,"only one derived text row created");
check((await ownerOcr.attach({...ocrArgs,text:"different synthetic text"},signal())).status==="denied","different OCR cannot silently replace existing derivative");
check((await list(d.client,"document_ocr")).length===0,"foreign account cannot read OCR content");
check((await list(c.client,"document_ocr")).length===1,"authorized read-only member can read active OCR");
check(ok(await db("documents").select("id"),"originals after OCR").length===originalCount,"OCR does not create an additional original document");
const photoTrash=await setTrash(a.client,"documents",photoArgs.id,"2000-01-01T00:00:00Z");
assert.equal(photoTrash.length,1);
check((await list(a.client,"document_ocr")).length===0&&(await list(c.client,"document_ocr")).length===0,"trashed original hides its derived text");
check((await ownerOcr.attach(ocrArgs,signal())).status==="denied","trashed original cannot acquire OCR");
const restorePhoto=(await ownerGateway.list(signal())).entries.find(x=>x.id===photoArgs.id&&x.kind==="document");
assert.ok(restorePhoto);
check((await ownerGateway.restore(restorePhoto,signal())).status==="restored","original photo restores independently");
check((await list(a.client,"document_ocr")).length===1,"restored original reveals same authorized derivative");
await expectBytes(a.client,photoArgs.id,photoBytes,"OCR and restoration never modify image bytes");


// HEIC/HEIF classification and storage tests use an explicitly synthetic
// ISO-BMFF container, NOT a decodable photograph or an iPhone preview test.
const heicBytes=Buffer.from(syntheticHevcContainer());
const heicArgs={...uploadArgs(null,null,true),householdId:null,name:"photo-fictive.HEIC",bytes:heicBytes,declaredType:"image/heic"};
check((await uploadOwner.importOriginal({...heicArgs,bytes:Buffer.from(syntheticHevcContainer("avif",["heic"]))},signal())).status==="denied","AVIF container rejected as HEIC");
const heicSaved=await uploadOwner.importOriginal(heicArgs,signal());
check(heicSaved.status==="published"&&heicSaved.outcome==="independent","synthetic HEIC container accepted as independent original");
const heicRow=(await list(a.client,"library",heicArgs.id))[0];
check(heicRow.media_type==="image/heic"&&heicRow.sha256===hash(heicBytes),"HEIC MIME and exact fingerprint persisted");
await expectBytes(a.client,heicArgs.id,heicBytes,"HEIC container bytes preserved without conversion");
await denyBytes(e.client,heicArgs.id,"HEIC personal original remains private from household admin");

// The pending request was already verified before it entered review.
// A new adapter represents reopening the application with the same account.
const reviewFor=user=>createLabUploadReview({api,client:user.client,service});
const reviewOwner=reviewFor(a),reviewAdmin=reviewFor(e),reviewForeign=reviewFor(d),reviewRemoved=reviewFor(b);
const reviewPage=await reviewOwner.list(H,signal());
const pendingReview=reviewPage.entries.find(x=>x.id===pendingArgs.id);
assert.ok(pendingReview);
check(reviewPage.complete&&pendingReview.householdId===H&&pendingReview.name===pendingArgs.name,"original uploader finds own pending review after reopening");
check(Object.keys(pendingReview).sort().join(",")==="byteSize,householdId,id,mediaType,name,reviewAt","review listing never exposes upload token, storage path or fingerprint");
check((await reviewOwner.list(null,signal())).entries.length===0,"personal list cannot expose household pending reviews");
check((await reviewAdmin.list(H,signal())).entries.length===0,"household admin cannot take over another uploader review");
await assert.rejects(reviewForeign.list(H,signal()));
await assert.rejects(reviewRemoved.list(H,signal()));
check(true,"foreign and revoked accounts cannot list pending review scope");
const reviewReq={id:pendingReview.id,reviewAt:pendingReview.reviewAt,confirmed:true};
const reviewPanelFor=(user,household)=>createLabUploadReviewPanelGateway({api,client:user.client,service},household);
const ownerReviewPanel=reviewPanelFor(a,H);
const ownerPersonalReviewPanel=reviewPanelFor(a,null);
const panelReviewPage=await ownerReviewPanel.list(signal());
check(panelReviewPage.complete&&panelReviewPage.entries.some(x=>x.id===pendingReview.id&&x.reviewAt===pendingReview.reviewAt),"candidate review panel contract returns the exact pending review");
check((await ownerPersonalReviewPanel.preserve(reviewReq,signal())).status==="denied","scope-bound review panel cannot publish from a different selected space");
check((await ownerReviewPanel.preserve({...reviewReq,confirmed:false},signal())).status==="denied","scope-bound review panel requires explicit confirmation");
check((await ownerReviewPanel.preserve({...reviewReq,reviewAt:"2000-01-01T00:00:00Z"},signal())).status==="denied","scope-bound panel rejects stale review confirmation");
check((await reviewOwner.preserve({...reviewReq,confirmed:false},signal())).status==="denied","second publication requires explicit confirmation");
check((await reviewAdmin.preserve(reviewReq,signal())).status==="denied"&&(await reviewForeign.preserve(reviewReq,signal())).status==="denied","only original authorized uploader may approve pending original");
check((await reviewOwner.preserve({...reviewReq,reviewAt:"2000-01-01T00:00:00Z"},signal())).status==="denied","stale review timestamp cannot authorize publication");
check((await rpc(a.client,"approve_upload_independent",{p_actor:a.id,p_id:pendingReview.id,p_review_at:pendingReview.reviewAt,p_size:newBytes.length,p_hash:hash(newBytes)})).error!==null,"client cannot invoke privileged review publication");
check(ok(await rpc(service,"approve_upload_independent",{p_actor:a.id,p_id:pendingReview.id,p_review_at:pendingReview.reviewAt,p_size:newBytes.length,p_hash:hash(photoBytes)}),"wrong review hash")===null,"review publication requires exact verified original fingerprint");
const reviewedRace=await Promise.all([ownerReviewPanel.preserve(reviewReq,signal()),reviewFor(a).preserve(reviewReq,signal())]);
check(reviewedRace.every(x=>x.status==="published"&&x.documentId===pendingArgs.id),"concurrent review confirmation returns one idempotent publication");
check((await list(a.client,"library",pendingArgs.id)).length===1&&!(await list(a.client,"links")).some(x=>x.document_id===pendingArgs.id),"review preserves original independently without automatic association");
check((await historyFor(a.client,targetPending)).length===1,"review creates no false item history");
await expectBytes(a.client,pendingArgs.id,newBytes,"reviewed original retains identical bytes");
const approvalRows=ok(await db("upload_review_approvals").select("*"),"private review receipts");
check(approvalRows.length===1&&approvalRows[0].actor_id===a.id&&approvalRows[0].decision==="independent","one explicit review approval recorded");
check((await table(a.client,"upload_review_approvals").select("*")).error!==null,"private review approval ledger not directly exposed");
check(!(await reviewOwner.list(H,signal())).entries.some(x=>x.id===pendingArgs.id),"published review disappears from pending list");
check(!(await ownerReviewPanel.list(signal())).entries.some(x=>x.id===pendingArgs.id),"candidate review panel refresh clears published review");
check((await ownerReviewPanel.preserve(reviewReq,signal())).status==="denied","stale UI confirmation cannot initiate another review publication");
const reviewedIntent=(await list(service,"upload_intents",pendingArgs.id))[0];
check(reviewedIntent.allow_independent===false&&reviewedIntent.target_revision===0&&reviewedIntent.reviewed_at!==null,"later approval preserves initial immutable reservation");
const reviewedRetry=await uploadOwner.importOriginal(pendingArgs,signal());
check(reviewedRetry.status==="published"&&reviewedRetry.outcome==="independent"&&!(await list(a.client,"links")).some(x=>x.document_id===pendingArgs.id),"original retry cannot silently relink reviewed document");
const reviewTrash=await setTrash(a.client,"documents",pendingArgs.id,"2000-01-01T00:00:00Z");
assert.equal(reviewTrash.length,1);
check((await reviewOwner.preserve(reviewReq,signal())).status==="published"&&(await list(a.client,"library",pendingArgs.id)).length===0,"replay is historical confirmation and cannot restore trashed original");
await expectBytes(service,pendingArgs.id,newBytes,"trashed reviewed document retains original bytes");

const reviewRaceTarget=randomUUID();
await insert("items",[{id:reviewRaceTarget,owner_id:e.id,household_id:H,name:"Revue après retrait"}]);
await insert("warranty_records",[warrantySeed(reviewRaceTarget)]);
const revokeReviewArgs=uploadArgs(reviewRaceTarget);
assert.equal((await uploadAdmin.importOriginal({...revokeReviewArgs,interruptAfterUpload:true},signal())).status,"interrupted");
assert.equal((await fields(e,reviewRaceTarget,0,{price:25}))?.revision,1);
assert.equal((await uploadAdmin.importOriginal(revokeReviewArgs,signal())).status,"needs_review");
const adminReviewPanel=reviewPanelFor(e,H);
const revokeReview=(await adminReviewPanel.list(signal())).entries.find(x=>x.id===revokeReviewArgs.id);
assert.ok(revokeReview);
ok(await db("members").delete().eq("household_id",H).eq("user_id",e.id),"revoke review uploader");
check((await reviewAdmin.preserve({id:revokeReview.id,reviewAt:revokeReview.reviewAt,confirmed:true},signal())).status==="denied","revoked uploader cannot publish a previously listed review");
await assert.rejects(reviewAdmin.list(H,signal()));
await assert.rejects(adminReviewPanel.preserve({id:revokeReview.id,reviewAt:revokeReview.reviewAt,confirmed:true},signal()));
check(true,"scope-bound review panel refuses a confirmation after membership revocation");
check((await list(a.client,"library",revokeReviewArgs.id)).length===0,"revoked review remains unpublished");
await expectBytes(service,revokeReviewArgs.id,newBytes,"revoked review bytes preserved for authorized reconciliation");
const reviewFinal=ok(await db("documents").select("id,byte_size,sha256"),"final reviewed original inventory");
check(reviewFinal.length===16,"only expected originals published after HEIC and review");
for(const r of reviewFinal){
  const stored=await readOriginal(service,r.id);
  assert.ok(stored&&stored.length===r.byte_size&&hash(stored)===r.sha256);
}
check(true,"all original bytes retained after supervised review");


// Workspace contract: independent originals, fixed scope, reversible trash.
// No privileged key for library reads/downloads or document transitions.
async function independentFor(user,householdId,pageSize=30){
  const session=ok(await user.client.auth.getSession(),"local library session").session;
  assert.ok(session?.access_token);
  return createLabIndependentLibrary({api,anonKey:config.ANON_KEY,accessToken:session.access_token,expectedUserId:user.id,householdId,pageSize});
}
const familyLibrary=await independentFor(a,H);
const ownLibrary=await independentFor(a,null);
const readerLibrary=await independentFor(c,H);
const removedLibrary=await independentFor(b,H);
const workspacePage=await familyLibrary.list(null,signal());
const workspacePhoto=workspacePage.entries.find(x=>x.id===photoArgs.id);
const standalone=workspacePage.entries.find(x=>x.id===fallbackArgs.id);
assert.ok(workspacePhoto&&standalone);
check(workspacePhoto.visibleLinks===1&&standalone.visibleLinks===0,"independent library includes linked and unlinked original");
check(workspacePage.entries.every(x=>x.householdId===H)&&!workspacePage.entries.some(x=>x.id===heicArgs.id),"workspace library never mixes personal and household originals");
check((await ownLibrary.list(null,signal())).entries.some(x=>x.id===heicArgs.id),"personal library lists standalone HEIC original");
check(!workspacePage.entries.some(x=>x.id===pendingArgs.id||x.id===revokeReviewArgs.id),"workspace excludes trashed and unpublished originals");
check(Object.keys(workspacePhoto).sort().join(",")==="byteSize,canTrash,householdId,id,mediaType,name,revision,visibleLinks","workspace projection exposes no private path or hash");
const fetchedPhoto=await familyLibrary.download({id:workspacePhoto.id,revision:workspacePhoto.revision},signal());
check(Buffer.from(await fetchedPhoto.arrayBuffer()).equals(photoBytes)&&fetchedPhoto.type==="image/png","workspace download verifies exact source bytes and media type");
await assert.rejects(ownLibrary.download({id:workspacePhoto.id,revision:workspacePhoto.revision},signal()));
check(true,"personal gateway cannot download household document by exact ID");
const readonlyPhoto=(await readerLibrary.list(null,signal())).entries.find(x=>x.id===photoArgs.id);
assert.ok(readonlyPhoto);
check(!readonlyPhoto.canTrash&&(await readerLibrary.trash({id:readonlyPhoto.id,revision:readonlyPhoto.revision,confirmed:true},signal())).status==="denied","read-only member sees original but cannot trash it");
await assert.rejects(removedLibrary.list(null,signal()));
check(true,"removed member cannot list selected household workspace");
const onePageLibrary=await independentFor(a,H,1);
let pageCursor=null,workspaceIds=[];
do{
  const page=await onePageLibrary.list(pageCursor,signal());
  workspaceIds.push(...page.entries.map(x=>x.id));
  pageCursor=page.nextCursor;
}while(pageCursor!==null&&workspaceIds.length<100);
check(workspaceIds.length===workspacePage.entries.length&&new Set(workspaceIds).size===workspaceIds.length,"workspace keyset pagination enumerates each active original once");
check((await familyLibrary.trash({id:workspacePhoto.id,revision:workspacePhoto.revision,confirmed:false},signal())).status==="denied","workspace requires explicit document trash confirmation");
const workspaceTrashRace=await Promise.all([
  familyLibrary.trash({id:workspacePhoto.id,revision:workspacePhoto.revision,confirmed:true},signal()),
  familyLibrary.trash({id:workspacePhoto.id,revision:workspacePhoto.revision,confirmed:true},signal())
]);
check(workspaceTrashRace.filter(x=>x.status==="trashed").length===1,"concurrent document trash confirms exactly one revision");
check(!(await familyLibrary.list(null,signal())).entries.some(x=>x.id===workspacePhoto.id),"trashed document hidden from independent library");
await expectBytes(service,photoArgs.id,photoBytes,"workspace trash preserves original bytes");
check(!(await list(a.client,"links")).some(x=>x.document_id===photoArgs.id),"trashed document hides its active links");
const scopedTrash=await gatewayFor(a,{householdId:H});
const personalScopedTrash=await gatewayFor(a,{householdId:null});
const workspaceTrashed=(await scopedTrash.list(signal())).entries.find(x=>x.id===photoArgs.id);
assert.ok(workspaceTrashed);
check(workspaceTrashed.revision===workspacePhoto.revision+1&&workspaceTrashed.shared,"scoped trash lists exact document lifecycle revision");
check((await personalScopedTrash.restore(workspaceTrashed,signal())).status==="not_available","personal trash cannot restore household document");
check((await scopedTrash.restore({...workspaceTrashed,revision:workspacePhoto.revision},signal())).status==="not_available","stale document revision cannot restore");
check((await scopedTrash.restore(workspaceTrashed,signal())).status==="restored","workspace trash restores original with next revision");
const restoredPhoto=(await familyLibrary.list(null,signal())).entries.find(x=>x.id===photoArgs.id);
check(restoredPhoto?.revision===workspacePhoto.revision+2&&restoredPhoto.visibleLinks===1,"workspace restore revives visible association and increments revision");
check((await familyLibrary.trash({id:workspacePhoto.id,revision:workspacePhoto.revision,confirmed:true},signal())).status==="denied","old active confirmation cannot trash restored document");
await assert.rejects(familyLibrary.download({id:workspacePhoto.id,revision:workspacePhoto.revision},signal()));
check(true,"download requires current active document revision");
const scopedItem=await trashItem(a,targetFresh,1,true,null);
assert.equal(scopedItem?.revision,2);
const scopedItemEntry=(await scopedTrash.list(signal())).entries.find(x=>x.id===targetFresh&&x.kind==="item");
assert.ok(scopedItemEntry);
check((await personalScopedTrash.restore(scopedItemEntry,signal())).status==="not_available","scoped item transaction cannot restore from another space");
check((await scopedTrash.restore(scopedItemEntry,signal())).status==="restored","scoped item restoration keeps item journal");
const boundImporter=createLabOriginalImportPanelGateway({api,client:a.client,service},null);
check((await boundImporter.submit({id:randomUUID(),token:randomUUID(),householdId:H,itemId:null,revision:null,allowIndependent:true,confirmed:true,
  file:new File([newBytes],"fictif.pdf",{type:"application/pdf"})},signal())).status==="denied","workspace import gateway cannot change its selected scope");
check(ok(await db("documents").select("id"),"workspace final originals").length===16,"workspace navigation and trash create no new original records");

console.log("TOTAL: "+count+" real Auth/Storage checks passed, synthetic PDFs, images and HEIC container only");
