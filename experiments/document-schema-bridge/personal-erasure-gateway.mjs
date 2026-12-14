// LOCAL ONLY. Synthetic personal-document erasure rehearsal. Never used
// in src or with hosted credentials. No actual account erasure operation.
// The exact job, actor and approved file inventory are server-bound.
import {createHash} from "node:crypto";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const buckets=new Set(["receipts","item-photos","mg-bridge-originals"]);
const sha=/^[a-f0-9]{64}$/;
function ok(result,label){if(result.error)throw Error(label);return result.data;}
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
function fileKey(f){return f.bucket+"\u0000"+f.path;}
function verifyFile(f,sealed){
  if(!f||!buckets.has(f.bucket)||typeof f.path!=="string"||f.path.length>1024||
    f.path.split("/").length!==2||f.path.split("/").some(part=>!part||part==="."||part==="..")||
    /[\\\x00-\x1f\x7f]/.test(f.path)||!uuid.test(f.objectId)||
    typeof f.version!=="string"||!Number.isFinite(Date.parse(f.version))||
    !Number.isSafeInteger(f.expectedSize)||f.expectedSize<1||f.expectedSize>33554432||
    (f.expectedHash!==null&&!sha.test(f.expectedHash))||(sealed&&!sha.test(f.verifiedHash)))
    throw Error("Invalid erasure inventory");
  if(f.bucket==="mg-bridge-originals"&&(!/^documents\/[a-f0-9-]+$/i.test(f.path)||!sha.test(f.expectedHash)))
    throw Error("Unverified independent original");
}
export function createLocalPersonalErasure({api,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
  const db=service.schema("mg_document_bridge");
  async function identify(token,signal){
    signal.throwIfAborted();
    const r=await service.auth.getUser(token);
    signal.throwIfAborted();
    // The local rehearsal explicitly refuses non-fixture accounts.
    if(r.error||!r.data.user?.id||!r.data.user.email?.endsWith("@example.test"))
      throw Error("Synthetic account required");
    return r.data.user.id;
  }
  async function call(fn,actor,job,extra={}){
    return ok(await db.rpc(fn,{p_actor:actor,p_job:job,...extra}),"Erasure step unavailable");
  }
  function validate(job,actor,id){
    if(!job||job.id!==id||job.actor_id!==actor||
      !["prepared","removing","documents_erased"].includes(job.phase)||
      !Array.isArray(job.files)||!Array.isArray(job.item_ids)||!Array.isArray(job.document_ids)||
      !Number.isSafeInteger(job.file_count)||job.file_count<0||job.file_count>500||
      !Number.isSafeInteger(job.item_count)||job.item_count<0||job.item_count>100||
      !Number.isSafeInteger(job.document_count)||job.document_count<0||job.document_count>250)
      throw Error("Unexpected erasure state");
    if(job.phase==="documents_erased"){
      if(job.files.length||job.item_ids.length||job.document_ids.length)throw Error("Incomplete receipt");
      return job;
    }
    if(job.files.length!==job.file_count||job.item_ids.length!==job.item_count||job.document_ids.length!==job.document_count||
       job.item_ids.some(id=>!uuid.test(id))||job.document_ids.some(id=>!uuid.test(id)))throw Error("Incomplete inventory");
    const keys=new Set();
    for(const f of job.files){
      verifyFile(f,job.phase==="removing");
      if(keys.has(fileKey(f)))throw Error("Duplicate file");
      keys.add(fileKey(f));
      if(f.bucket==="mg-bridge-originals"?!job.document_ids.includes(f.path.split("/")[1]):!job.item_ids.includes(f.path.split("/")[0]))
        throw Error("Unexpected path");
    }
    return job;
  }
  const summary=job=>({phase:job.phase,files:job.file_count,items:job.item_count,documents:job.document_count});
  async function readHash(f,signal){
    signal.throwIfAborted();
    const result=await service.storage.from(f.bucket).download(f.path);
    signal.throwIfAborted();
    if(result.error||!result.data||result.data.size!==f.expectedSize)throw Error("Original unreadable or changed");
    const bytes=Buffer.from(await result.data.arrayBuffer());
    signal.throwIfAborted();
    const hash=digest(bytes);
    if(f.expectedHash!==null&&hash!==f.expectedHash)throw Error("Original fingerprint mismatch");
    return hash;
  }
  // No caller-supplied path, actor, list, target account or raw service API.
  // Tests may interrupt after one successful file removal to prove resume.
  return {
    async run({jobId,confirmation,prepareOnly=false,interruptAfterOne=false},token,signal){
      if(confirmation!=="SUPPRIMER"||!uuid.test(jobId))return {status:"denied"};
      const actor=await identify(token,signal);
      let job=await call("prepare_personal_erasure",actor,jobId);
      signal.throwIfAborted();
      if(job===null)return {status:"denied"};
      job=validate(job,actor,jobId);
      if(prepareOnly||job.phase==="documents_erased")return {status:job.phase,...summary(job)};
      if(job.phase==="prepared"){
        const verified=[];
        let total=0;
        for(const f of job.files){
          total+=f.expectedSize;
          if(total>64*1024*1024)throw Error("Fixture erasure exceeds verification bound");
          verified.push({...f,verifiedHash:await readHash(f,signal)});
        }
        if(await identify(token,signal)!==actor)throw Error("Actor changed");
        job=validate(await call("seal_personal_erasure",actor,jobId,{p_verified:verified}),actor,jobId);
      }
      let removed=0;
      for(const f of job.files){
        signal.throwIfAborted();
        const remain=await call("remaining_personal_erasure",actor,jobId);
        if(!Array.isArray(remain))throw Error("Inventory changed; no further removals");
        const matching=remain.find(row=>fileKey(row)===fileKey(f));
        if(!matching)continue; // Already absent from verified storage metadata.
        if(await readHash(f,signal)!==f.verifiedHash)throw Error("Sealed bytes changed");
        if(await identify(token,signal)!==actor)throw Error("Actor changed");
        const result=await service.storage.from(f.bucket).remove([f.path]);
        signal.throwIfAborted();
        if(result.error||!Array.isArray(result.data)||result.data.length!==1||result.data[0].name!==f.path)
          throw Error("Storage removal unconfirmed");
        const after=await call("remaining_personal_erasure",actor,jobId);
        if(!Array.isArray(after)||after.some(row=>fileKey(row)===fileKey(f)))throw Error("File still registered");
        if(interruptAfterOne&&++removed===1)return {status:"interrupted",...summary(job)};
      }
      if(await identify(token,signal)!==actor)throw Error("Actor changed");
      const done=validate(await call("finish_personal_erasure",actor,jobId),actor,jobId);
      if(done.phase!=="documents_erased")throw Error("Document cleanup not confirmed");
      return {status:"documents_erased",...summary(done)};
    }
  };
}
