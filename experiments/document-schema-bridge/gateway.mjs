// LOCAL ONLY. Uses real legacy public tables plus the disposable bridge.
// No hosted credentials, service client in browser, external calls or AI.
import {createHash} from "node:crypto";
import {createClient} from "@supabase/supabase-js";
import {classifyOriginal} from "../../src/lib/original-media.ts";
import {projectIndependentPage} from "../../src/lib/independent-library.ts";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createActualSchemaLibrary({api,anonKey,accessToken,expectedUserId,householdId,transition,itemTransition,pageSize=30}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
  if((householdId!==null&&!uuid.test(householdId))||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)throw Error("Invalid scope/page");
  const client=createClient(api,anonKey,{global:{headers:{Authorization:"Bearer "+accessToken}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const db=client.schema("mg_document_bridge");
  const scope=q=>householdId===null?q.is("household_id",null):q.eq("household_id",householdId);
  async function check(signal){
    signal.throwIfAborted();
    const r=await client.auth.getUser(accessToken);
    signal.throwIfAborted();
    if(r.error||r.data.user?.id!==expectedUserId)throw Error("Session unavailable");
    if(householdId!==null){
      const m=await client.from("household_members").select("household_id").eq("user_id",expectedUserId)
        .eq("household_id",householdId).abortSignal(signal).maybeSingle();
      signal.throwIfAborted();
      if(m.error||!m.data)throw Error("Scope unavailable");
    }
  }
  async function meta(id,revision,signal){
    if(!uuid.test(id)||!Number.isSafeInteger(revision)||revision<0)throw Error("Invalid document");
    const r=await scope(db.from("documents").select("id,original_name,household_id,byte_size,media_type,lifecycle_revision,sha256")
      .eq("id",id).eq("lifecycle_revision",revision).is("trashed_at",null)).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    if(r.error||!r.data||r.data.household_id!==householdId||r.data.id!==id||r.data.lifecycle_revision!==revision||
       !Number.isSafeInteger(r.data.byte_size)||r.data.byte_size<1||r.data.byte_size>8*1024*1024||
       !/^[a-f0-9]{64}$/.test(r.data.sha256))throw Error("Original unavailable");
    return r.data;
  }
  async function change(entry,toTrash,signal){
    await check(signal);
    if(entry.confirmed!==true||!uuid.test(entry.id)||!Number.isSafeInteger(entry.revision)||entry.revision<0||
       entry.revision>=Number.MAX_SAFE_INTEGER||(!toTrash&&!Number.isFinite(Date.parse(entry.trashedAt))))return {status:"denied"};
    const mutate=entry.kind==='item'?itemTransition:transition;
    if(typeof mutate!=='function')return {status:'denied'};
    const r=await mutate({id:entry.id,householdId,revision:entry.revision,expectedTrash:toTrash?null:entry.trashedAt,trash:toTrash},accessToken,signal);
    signal.throwIfAborted();
    await check(signal);
    if(!r||r.id!==entry.id||r.revision!==entry.revision+1||
      (toTrash?(r.status!=="trashed"||!Number.isFinite(Date.parse(r.trashedAt))):(r.status!=="restored"||r.trashedAt!==null)))return {status:"denied"};
    return r;
  }
  return {
    async list(cursor,signal){
      await check(signal);
      if(cursor!==null&&!uuid.test(cursor))throw Error("Invalid cursor");
      let q=scope(db.from("library").select("id,original_name,household_id,byte_size,media_type,lifecycle_revision,can_trash,visible_links").order("id").limit(pageSize+1));
      if(cursor!==null)q=q.gt("id",cursor);
      const r=await q.abortSignal(signal);
      signal.throwIfAborted();
      if(r.error||!Array.isArray(r.data)||r.data.length>pageSize+1)throw Error("Library unavailable");
      await check(signal);
      const entries=r.data.slice(0,pageSize).map(x=>({id:x.id,name:x.original_name,householdId:x.household_id,
        byteSize:x.byte_size,mediaType:x.media_type,revision:x.lifecycle_revision,visibleLinks:x.visible_links,canTrash:x.can_trash}));
      return projectIndependentPage({entries,nextCursor:r.data.length>pageSize?entries.at(-1)?.id??null:null},householdId,cursor);
    },
    async download({id,revision},signal){
      await check(signal);
      const before=await meta(id,revision,signal);
      const r=await client.storage.from("mg-bridge-originals").download("documents/"+id);
      signal.throwIfAborted();
      if(r.error||!r.data||r.data.size!==before.byte_size)throw Error("Original unavailable");
      const bytes=Buffer.from(await r.data.arrayBuffer());
      signal.throwIfAborted();
      if(createHash("sha256").update(bytes).digest("hex")!==before.sha256||classifyOriginal(before.original_name,bytes)!==before.media_type)throw Error("Integrity mismatch");
      await check(signal);
      const after=await meta(id,revision,signal);
      if(after.sha256!==before.sha256||after.byte_size!==before.byte_size||after.media_type!==before.media_type||after.original_name!==before.original_name)throw Error("Original changed");
      return new Blob([bytes],{type:before.media_type});
    },
    trash:(entry,signal)=>change({...entry,kind:'document'},true,signal),
    trashItem:(entry,signal)=>change({...entry,kind:'item'},true,signal),
    async listTrash(signal){
      await check(signal);
      const [documents,items]=await Promise.all([
        scope(db.from("trash").select("id,original_name,household_id,lifecycle_revision,trashed_at").order("id").limit(101)).abortSignal(signal),
        scope(db.from("item_trash").select("id,name,household_id,revision,trashed_at").order("id").limit(101)).abortSignal(signal)
      ]);
      signal.throwIfAborted();
      if(documents.error||items.error||!Array.isArray(documents.data)||!Array.isArray(items.data))throw Error("Trash unavailable");
      await check(signal);
      const project=(row,kind)=>{
        const revision=kind==="item"?row.revision:row.lifecycle_revision;
        const name=kind==="item"?row.name:row.original_name;
        if(row.household_id!==householdId||!uuid.test(row.id)||typeof name!=="string"||
          !Number.isSafeInteger(revision)||revision<1||!Number.isFinite(Date.parse(row.trashed_at)))throw Error("Invalid trash row");
        return {id:row.id,kind,name,shared:householdId!==null,revision,trashedAt:row.trashed_at};
      };
      const entries=[...documents.data.map(row=>project(row,"document")),...items.data.map(row=>project(row,"item"))]
        .sort((a,b)=>a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
      return {entries:entries.slice(0,100),complete:entries.length<=100};
    },
    async restore(entry,signal){
      if(entry.kind!=="document"&&entry.kind!=="item")return {status:"not_available"};
      const r=await change({...entry,confirmed:true},false,signal);
      return r.status==="restored"?{status:"restored",id:r.id,kind:entry.kind,revision:r.revision,trashedAt:null}:{status:"not_available"};
    }
  };
}
