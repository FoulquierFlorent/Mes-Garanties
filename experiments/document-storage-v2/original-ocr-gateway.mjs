// LOCAL LAB ONLY. Store a locally obtained, explicitly confirmed OCR result.
// No paid provider, separate PDF, or automatic association. Never send text
// from this gateway to logs.
import {createHash} from "node:crypto";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createLabOriginalOcr({api,client,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  async function actor(signal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser();
    signal.throwIfAborted();
    if(error||!data.user?.id)throw Error("Local actor unavailable");
    return data.user.id;
  }
  return {
    async attach({documentId,confirmed,text},signal){
      if(confirmed!==true||!uuid.test(documentId)||typeof text!=="string"||!text.trim()||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)||Buffer.byteLength(text,"utf8")>24000)return {status:"denied"};
      const userId=await actor(signal);
      const r=await client.schema("mg_doc_lab").from("library").select("id,byte_size,sha256").eq("id",documentId).maybeSingle();
      signal.throwIfAborted();
      if(r.error||!r.data||r.data.id!==documentId)return {status:"denied"};
      const blob=await client.storage.from("mg-documents-lab").download("documents/"+documentId);
      signal.throwIfAborted();
      if(blob.error||!blob.data||blob.data.size!==r.data.byte_size||blob.data.size>8*1024*1024)return {status:"denied"};
      const bytes=Buffer.from(await blob.data.arrayBuffer());
      signal.throwIfAborted();
      const hash=createHash("sha256").update(bytes).digest("hex");
      if(hash!==r.data.sha256||await actor(signal)!==userId)return {status:"denied"};
      const saved=await service.schema("mg_doc_lab").rpc("save_document_ocr",{p_actor:userId,p_document:documentId,p_hash:hash,p_body:text});
      signal.throwIfAborted();
      if(saved.error)throw Error("OCR storage unavailable");
      return saved.data?.status==="stored"&&saved.data.documentId===documentId?{status:"stored",documentId}:{status:"denied"};
    }
  };
}
