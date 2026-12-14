// LOCAL LAB ONLY. The trusted fixture accepts synthetic PDF/image bytes and
// verifies an end-user JWT. No production endpoint, overwrite or deletion.
import {createHash} from "node:crypto";
import {classifyOriginal} from "../../src/lib/original-media.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const max=8*1024*1024;
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
export function createLabOriginalUpload({api,client,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  const db=service.schema("mg_doc_lab"),bucket=service.storage.from("mg-documents-lab");
  async function actor(signal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser();
    signal.throwIfAborted();
    if(error||!data.user?.id)throw Error("Local actor unavailable");
    return data.user.id;
  }
  async function read(path,signal){
    signal.throwIfAborted();
    const result=await bucket.download(path);
    signal.throwIfAborted();
    if(result.error||!result.data||result.data.size<1||result.data.size>max)return null;
    const bytes=Buffer.from(await result.data.arrayBuffer());
    signal.throwIfAborted();
    return bytes;
  }
  return {
    async importOriginal({id,token,householdId,itemId=null,revision=null,allowIndependent=false,confirmed,name,bytes,declaredType,interruptAfterUpload=false},signal){
      if(confirmed!==true||!uuid.test(id)||!uuid.test(token)||(householdId!==null&&!uuid.test(householdId))||
        !(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>max||
        !classifyOriginal(name,bytes,declaredType)||
        typeof allowIndependent!=="boolean"||
        ((itemId===null)!==(revision===null))||
        (itemId!==null&&(!uuid.test(itemId)||!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER))||
        (itemId===null&&!allowIndependent))return {status:"denied"};
      // Take a stable copy before any await. The worker calculates type, size
      // and fingerprint; the browser's MIME claim is not authoritative.
      const original=Buffer.from(bytes),fingerprint=hash(original);
      const media=classifyOriginal(name,original,declaredType);
      if(!media)return {status:"denied"};
      const userId=await actor(signal);
      const claim=await db.rpc("claim_upload_v2",{
        p_actor:userId,p_id:id,p_token:token,p_household:householdId,p_name:name,p_size:original.length,
        p_hash:fingerprint,p_item:itemId,p_revision:revision,p_allow_independent:allowIndependent,p_media:media
      });
      signal.throwIfAborted();
      if(claim.error)throw Error("Upload reservation unavailable");
      if(!claim.data)return {status:"denied"};
      if(claim.data.documentId!==id||![null,"linked","independent"].includes(claim.data.outcome))throw Error("Unexpected upload reservation");
      const path="documents/"+id;
      let stored=await read(path,signal);
      if(!stored){
        if(claim.data.outcome!==null)return {status:"quarantined"};
        if(await actor(signal)!==userId)return {status:"denied"};
        await bucket.upload(path,original,{contentType:media,upsert:false});
        stored=await read(path,signal);
      }
      if(!stored||!stored.equals(original)||hash(stored)!==fingerprint)return {status:"quarantined"};
      if(interruptAfterUpload)return {status:"interrupted"};
      if(await actor(signal)!==userId)return {status:"denied"};
      const finished=await db.rpc("finish_upload_v2",{
        p_actor:userId,p_id:id,p_token:token,p_size:stored.length,p_hash:hash(stored)
      });
      signal.throwIfAborted();
      if(finished.error)throw Error("Upload publication not confirmed");
      if(!finished.data)return {status:"quarantined"};
      if(finished.data.documentId!==id)throw Error("Unexpected upload publication");
      if(finished.data.status==="needs_review")return {status:"needs_review",documentId:id};
      if(finished.data.status!=="published"||!["linked","independent"].includes(finished.data.outcome))throw Error("Unexpected upload publication");
      return {status:"published",documentId:id,outcome:finished.data.outcome,linkedRevision:finished.data.linkedRevision};
    }
  };
}


// The exact candidate panel contract, kept in the laboratory. The browser
// would call a trusted server endpoint in production; never ship service here.
export function createLabOriginalImportPanelGateway(options,householdId=undefined){
  const worker=createLabOriginalUpload(options);
  return {
    async submit(request,signal){
      signal.throwIfAborted();
      if((householdId!==undefined&&request.householdId!==householdId)||!(request.file instanceof Blob)||request.file.size<1||request.file.size>max)return {status:"denied"};
      const bytes=new Uint8Array(await request.file.arrayBuffer());
      signal.throwIfAborted();
      return worker.importOriginal({
        id:request.id,token:request.token,householdId:request.householdId,itemId:request.itemId,
        revision:request.revision,allowIndependent:request.allowIndependent,confirmed:request.confirmed,
        name:request.file.name,declaredType:request.file.type,bytes
      },signal);
    }
  };
}
