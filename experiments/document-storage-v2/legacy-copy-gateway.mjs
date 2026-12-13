// LOCAL LAB ONLY. Immutable synthetic source bucket; no production client,
// no delete/move, no upsert, no copy from arbitrary paths or network URLs.
import {createHash} from "node:crypto";
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const max=8*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const validKey=/^originals\/[a-f0-9-]{36}\.pdf$/;
export function createLabLegacyCopy({api,client,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  const source=service.storage.from("mg-legacy-copy-lab"), target=service.storage.from("mg-documents-lab");
  const db=service.schema("mg_doc_lab");
  async function actor(signal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser();
    signal.throwIfAborted();
    if(error||!data.user?.id)throw Error("Local actor unavailable");
    return data.user.id;
  }
  async function read(bucket,key,signal){
    signal.throwIfAborted();
    const r=await bucket.download(key);
    signal.throwIfAborted();
    if(r.error||!r.data||r.data.size<1||r.data.size>max)return null;
    const bytes=Buffer.from(await r.data.arrayBuffer());
    signal.throwIfAborted();
    return bytes;
  }
  return {
    async copy({manifestId,token,confirmed,interruptAfterCopy=false},signal){
      if(confirmed!==true||!uuid.test(manifestId)||!uuid.test(token))return {status:"denied"};
      const userId=await actor(signal);
      const claim=await db.rpc("claim_legacy_copy",{p_actor:userId,p_manifest:manifestId,p_token:token});
      signal.throwIfAborted();
      if(claim.error)throw Error("Copy reservation unavailable");
      const m=claim.data;
      if(!m)return {status:"denied"};
      if(!uuid.test(m.documentId)||!validKey.test(m.sourceKey)||!Number.isSafeInteger(m.byteSize)||m.byteSize<1||m.byteSize>max||!/^[a-f0-9]{64}$/.test(m.sha256))
        throw Error("Invalid authorized manifest");
      const original=await read(source,m.sourceKey,signal);
      if(!original||original.length!==m.byteSize||sha(original)!==m.sha256)return {status:"quarantined"};
      const path="documents/"+m.documentId;
      // Resume only the identical reserved destination. An existing object
      // is never overwritten, even if the bytes differ.
      let copied=await read(target,path,signal);
      if(!copied){
        if(m.outcome!==null)return {status:"quarantined"};
        if(await actor(signal)!==userId)return {status:"denied"};
        await target.upload(path,original,{contentType:"application/pdf",upsert:false});
        // A transport error may have committed; verify bytes, do not delete.
        copied=await read(target,path,signal);
      }
      if(!copied||!copied.equals(original)||sha(copied)!==m.sha256)return {status:"quarantined"};
      if(interruptAfterCopy)return {status:"interrupted"};
      // Source is a frozen fixture, and we still check a second read.
      const reread=await read(source,m.sourceKey,signal);
      if(!reread||!reread.equals(original))return {status:"quarantined"};
      if(await actor(signal)!==userId)return {status:"denied"};
      const published=await db.rpc("finish_legacy_copy",{
        p_actor:userId,p_manifest:manifestId,p_token:token,p_size:copied.length,p_hash:sha(copied)
      });
      signal.throwIfAborted();
      if(published.error)throw Error("Copy publication not confirmed");
      if(!published.data)return {status:"quarantined"};
      if(published.data.documentId!==m.documentId||!["linked","independent"].includes(published.data.outcome))throw Error("Unexpected publication");
      return {status:"published",documentId:m.documentId,outcome:published.data.outcome};
    }
  };
}
