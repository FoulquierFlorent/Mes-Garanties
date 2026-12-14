// LOCAL LAB ONLY. End-user JWT, no service key, no public/signed URLs.
// Exact scope is fixed at creation; recheck membership and bytes on each action.
import {createHash} from "node:crypto";
import {createClient} from "@supabase/supabase-js";
import {classifyOriginal} from "../../src/lib/original-media.ts";
import {projectIndependentPage} from "../../src/lib/independent-library.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createLabIndependentLibrary({api,anonKey,accessToken,expectedUserId,householdId,pageSize=30}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback lab required");
  if((householdId!==null&&!uuid.test(householdId))||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)throw Error("Invalid scope/page");
  const client=createClient(api,anonKey,{global:{headers:{Authorization:"Bearer "+accessToken}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const db=client.schema("mg_doc_lab");
  const scope=q=>householdId===null?q.is("household_id",null):q.eq("household_id",householdId);
  async function check(signal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser(accessToken);
    signal.throwIfAborted();
    if(error||data.user?.id!==expectedUserId)throw Error("Session unavailable");
    if(householdId!==null){
      const r=await db.from("members").select("household_id").eq("user_id",expectedUserId).eq("household_id",householdId).abortSignal(signal).maybeSingle();
      signal.throwIfAborted();
      if(r.error||!r.data)throw Error("Scope unavailable");
    }
  }
  async function metadata(id,revision,signal){
    if(!uuid.test(id)||!Number.isSafeInteger(revision)||revision<0)throw Error("Invalid original");
    const r=await scope(db.from("library").select("id,original_name,household_id,byte_size,media_type,lifecycle_revision,sha256").eq("id",id).eq("lifecycle_revision",revision)).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    if(r.error||!r.data||r.data.id!==id||r.data.household_id!==householdId||r.data.lifecycle_revision!==revision||
      !Number.isSafeInteger(r.data.byte_size)||r.data.byte_size<1||r.data.byte_size>8*1024*1024||!/^[a-f0-9]{64}$/.test(r.data.sha256))throw Error("Original unavailable");
    return r.data;
  }
  return {
    async list(cursor,signal){
      await check(signal);
      if(cursor!==null&&!uuid.test(cursor))throw Error("Invalid cursor");
      let q=scope(db.from("workspace_library").select("id,original_name,household_id,byte_size,media_type,lifecycle_revision,can_trash,visible_links").order("id").limit(pageSize+1));
      if(cursor!==null)q=q.gt("id",cursor);
      const r=await q.abortSignal(signal);
      signal.throwIfAborted();
      if(r.error||!Array.isArray(r.data)||r.data.length>pageSize+1)throw Error("Library unavailable");
      await check(signal);
      const entries=r.data.slice(0,pageSize).map(x=>({id:x.id,name:x.original_name,householdId:x.household_id,byteSize:x.byte_size,
        mediaType:x.media_type,revision:x.lifecycle_revision,visibleLinks:x.visible_links,canTrash:x.can_trash}));
      return projectIndependentPage({entries,nextCursor:r.data.length>pageSize?entries.at(-1)?.id??null:null},householdId,cursor);
    },
    async download({id,revision},signal){
      await check(signal);
      const before=await metadata(id,revision,signal);
      const r=await client.storage.from("mg-documents-lab").download("documents/"+id);
      signal.throwIfAborted();
      if(r.error||!r.data||r.data.size!==before.byte_size)throw Error("Original unavailable");
      const bytes=Buffer.from(await r.data.arrayBuffer());
      signal.throwIfAborted();
      if(createHash("sha256").update(bytes).digest("hex")!==before.sha256||classifyOriginal(before.original_name,bytes)!==before.media_type)throw Error("Original integrity mismatch");
      await check(signal);
      const after=await metadata(id,revision,signal);
      if(after.sha256!==before.sha256||after.byte_size!==before.byte_size||after.media_type!==before.media_type||after.original_name!==before.original_name)throw Error("Original changed");
      return new Blob([bytes],{type:before.media_type});
    },
    async trash({id,revision,confirmed},signal){
      if(confirmed!==true||!uuid.test(id)||!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)return {status:"denied"};
      await check(signal);
      const r=await scope(db.from("documents").update({trashed_at:new Date().toISOString()}).eq("id",id)
        .is("trashed_at",null).eq("lifecycle_revision",revision)).select("id,trashed_at,lifecycle_revision").abortSignal(signal).maybeSingle();
      signal.throwIfAborted();
      if(r.error)throw Error("Trash state unavailable");
      await check(signal);
      if(!r.data||r.data.id!==id||r.data.lifecycle_revision!==revision+1||!r.data.trashed_at)return {status:"denied"};
      return {status:"trashed",id,revision:r.data.lifecycle_revision,trashedAt:r.data.trashed_at};
    }
  };
}
