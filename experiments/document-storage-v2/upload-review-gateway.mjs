// LOCAL LAB ONLY. The authorized uploader may explicitly preserve a
// previously verified pending original independently in its original scope.
// No overwrite, re-upload, deletion, token exposure or silent association.
import {createHash} from "node:crypto";
import {classifyOriginal} from "../../src/lib/original-media.ts";
import {projectUploadReviews} from "../../src/lib/upload-review.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createLabUploadReview({api,client,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  const db=service.schema("mg_doc_lab");
  async function actor(signal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser();
    signal.throwIfAborted();
    if(error||!data.user?.id)throw Error("Local actor unavailable");
    return data.user.id;
  }
  return {
    async list(householdId,signal,limit=20){
      if((householdId!==null&&!uuid.test(householdId))||!Number.isInteger(limit)||limit<1||limit>100)throw Error("Invalid review scope");
      const userId=await actor(signal);
      const result=await db.rpc("list_upload_reviews",{p_actor:userId,p_household:householdId,p_limit:limit});
      signal.throwIfAborted();
      if(result.error||!Array.isArray(result.data)||result.data.length>limit+1||await actor(signal)!==userId)throw Error("Review list unavailable");
      return {entries:result.data.slice(0,limit),complete:result.data.length<=limit};
    },
    async preserve({id,reviewAt,confirmed},signal){
      if(confirmed!==true||!uuid.test(id)||typeof reviewAt!=="string"||!Number.isFinite(Date.parse(reviewAt)))return {status:"denied"};
      const userId=await actor(signal);
      const result=await db.rpc("inspect_upload_review",{p_actor:userId,p_id:id,p_review_at:reviewAt});
      signal.throwIfAborted();
      if(result.error)throw Error("Review unavailable");
      const expected=result.data;
      if(!expected||expected.id!==id)return {status:"denied"};
      const stored=await service.storage.from("mg-documents-lab").download("documents/"+id);
      signal.throwIfAborted();
      if(stored.error||!stored.data||stored.data.size!==expected.byteSize||stored.data.size>8*1024*1024)return {status:"quarantined"};
      const bytes=Buffer.from(await stored.data.arrayBuffer());
      signal.throwIfAborted();
      const hash=createHash("sha256").update(bytes).digest("hex");
      if(hash!==expected.sha256||classifyOriginal(expected.name,bytes)!==expected.mediaType)return {status:"quarantined"};
      if(await actor(signal)!==userId)return {status:"denied"};
      const saved=await db.rpc("approve_upload_independent",{p_actor:userId,p_id:id,p_review_at:reviewAt,p_size:bytes.length,p_hash:hash});
      signal.throwIfAborted();
      if(saved.error)throw Error("Review publication not confirmed");
      if(!saved.data)return {status:"denied"};
      if(saved.data.status!=="published"||saved.data.documentId!==id||saved.data.outcome!=="independent"||saved.data.reviewAt!==reviewAt)
        throw Error("Unexpected review receipt");
      return {status:"published",documentId:id,reviewAt};
    }
  };
}


// Bind the UI contract to exactly one scope. Re-read the scoped review
// before submission; the underlying transaction also verifies ownership,
// membership, timestamp and fingerprint. No scope or service token is
// accepted from the UI confirmation payload.
export function createLabUploadReviewPanelGateway(options,householdId){
  const worker=createLabUploadReview(options);
  return {
    async list(signal){
      return projectUploadReviews(await worker.list(householdId,signal),householdId);
    },
    async preserve(request,signal){
      if(request.confirmed!==true)return {status:"denied"};
      const current=projectUploadReviews(await worker.list(householdId,signal,100),householdId);
      signal.throwIfAborted();
      if(!current.entries.some(row=>row.id===request.id&&row.reviewAt===request.reviewAt))return {status:"denied"};
      return worker.preserve(request,signal);
    }
  };
}
