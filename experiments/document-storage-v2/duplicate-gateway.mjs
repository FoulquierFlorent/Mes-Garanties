// LOCAL LAB ONLY. The caller constructs all clients against the disposable
// loopback Supabase stack. This is not a production route or upload endpoint.
import { createHash } from "node:crypto";
import { findIdenticalDocuments, MAX_LOCAL_FINGERPRINT_BYTES } from "../../src/lib/duplicate-detection.ts";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const bucket="mg-documents-lab";
const MAX_RESULTS=20;
const ok=(r)=>{if(r.error)throw Error("Duplicate verification unavailable");return r.data;};
function fingerprint(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_LOCAL_FINGERPRINT_BYTES)return null;
  return {sha256:hash(bytes),byteSize:bytes.length};
}
export function createLabDocumentReuse({api,client,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  const userSchema=client.schema("mg_doc_lab");
  async function actor(signal){
    signal.throwIfAborted();
    const user=ok(await client.auth.getUser()).user;
    signal.throwIfAborted();
    if(!user?.id)throw Error("Session unavailable");
    return user.id;
  }
  async function target(itemId,signal){
    const userId=await actor(signal);
    const item=ok(await userSchema.from("active_items").select("id,owner_id,household_id,scope_key").eq("id",itemId).maybeSingle());
    signal.throwIfAborted();
    if(!item||item.id!==itemId)return null;
    if(item.household_id===null){
      if(item.owner_id!==userId)return null;
      return {userId,scope:{kind:"personal",id:userId},scopeKey:item.scope_key};
    }
    const membership=ok(await userSchema.from("members").select("role").eq("household_id",item.household_id).eq("user_id",userId).maybeSingle());
    signal.throwIfAborted();
    if(!membership||!(["owner","admin"].includes(membership.role)||(membership.role==="member"&&item.owner_id===userId)))return null;
    return {userId,scope:{kind:"household",id:item.household_id},scopeKey:item.scope_key};
  }
  async function search(itemId,bytes,signal){
    const fp=fingerprint(bytes);
    if(!fp)return {matches:[],complete:false};
    const scope=await target(itemId,signal);
    if(!scope)return {matches:[],complete:false};
    const rows=ok(await userSchema.from("library").select("id,original_name,sha256,byte_size,scope_key")
      .eq("scope_key",scope.scopeKey).eq("sha256",fp.sha256).eq("byte_size",fp.byteSize)
      .order("id").limit(MAX_RESULTS+1));
    signal.throwIfAborted();
    const current=await target(itemId,signal);
    if(!current||current.userId!==scope.userId||current.scopeKey!==scope.scopeKey)throw Error("Scope changed");
    if(rows.some(row=>row.scope_key!==scope.scopeKey))throw Error("Unexpected scope");
    const mapped=rows.slice(0,MAX_RESULTS).map(row=>({id:row.id,scope:scope.scope,kind:"original",name:row.original_name,sha256:row.sha256,byteSize:Number(row.byte_size)}));
    const matches=findIdenticalDocuments({id:"",scope:scope.scope,kind:"original",name:"local.pdf",...fp},mapped);
    return {matches:matches.map(row=>({id:row.id,name:row.name,byteSize:row.byteSize})),complete:rows.length<=MAX_RESULTS};
  }
  async function reuse({itemId,revision,documentId,bytes,confirmed},signal){
    signal.throwIfAborted();
    if(confirmed!==true||!Number.isSafeInteger(revision)||revision<0)return null;
    const fp=fingerprint(bytes);
    if(!fp)return null;
    const scope=await target(itemId,signal);
    if(!scope)return null;
    // Read under the end user's JWT, not the service key. The selected
    // document must still be active and have the exact expected fingerprint.
    const row=ok(await userSchema.from("library").select("id,scope_key,sha256,byte_size,original_name").eq("id",documentId)
      .eq("scope_key",scope.scopeKey).eq("sha256",fp.sha256).eq("byte_size",fp.byteSize).maybeSingle());
    signal.throwIfAborted();
    if(!row||row.id!==documentId||row.scope_key!==scope.scopeKey||/\.ocr\.txt$/i.test(row.original_name))return null;
    const download=await client.storage.from(bucket).download("documents/"+row.id);
    signal.throwIfAborted();
    if(download.error||!download.data)return null;
    const actual=Buffer.from(await download.data.arrayBuffer());
    signal.throwIfAborted();
    if(actual.length!==fp.byteSize||hash(actual)!==fp.sha256||!actual.equals(Buffer.from(bytes)))return null;
    const current=await target(itemId,signal);
    if(!current||current.userId!==scope.userId||current.scopeKey!==scope.scopeKey)return null;
    // Existing transaction checks current item/document rights, active states,
    // revision and scope again while locked and creates a single journal entry.
    // No upload, overwrite, deletion or new document row is performed.
    const saved=ok(await service.schema("mg_doc_lab").rpc("save_item_document_link",{
      p_actor:current.userId,p_item:itemId,p_revision:revision,p_document:documentId,p_attach:true
    }));
    signal.throwIfAborted();
    return saved?.id===itemId&&saved.revision===revision+1?{id:documentId,itemId,revision:saved.revision,avoidedUploadBytes:fp.byteSize}:null;
  }
  return {search,reuse};
}
