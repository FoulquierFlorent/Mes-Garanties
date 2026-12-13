// LAB ONLY. Read-only adapter for the candidate ItemHistoryPanel.
// Fixed end-user JWT; never use a service-role key to read history.
import { createClient } from "@supabase/supabase-js";
import type { ItemHistoryGateway } from "../../src/components/ItemHistoryPanel";
import { projectHistoryPage } from "../../src/lib/item-history";

export function createLabItemHistoryGateway(options:{
  api:string;anonKey:string;accessToken:string;expectedUserId:string;limit?:number;
}):ItemHistoryGateway{
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_STORAGE_LAB!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(options.api))throw Error("Disposable loopback lab required");
  const limit=options.limit??100;
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error("Invalid history limit");
  const client=createClient(options.api,options.anonKey,{
    global:{headers:{Authorization:"Bearer "+options.accessToken}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
  const schema=client.schema("mg_doc_lab");
  async function checkUser(signal:AbortSignal){
    signal.throwIfAborted();
    const {data,error}=await client.auth.getUser(options.accessToken);
    signal.throwIfAborted();
    if(error||data.user?.id!==options.expectedUserId)throw Error("History session unavailable");
  }
  async function snapshot(id:string,signal:AbortSignal){
    const {data:item,error:ie}=await schema.from("items").select("id,scope_key,trashed_at,journaled")
      .eq("id",id).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    if(ie||!item||item.id!==id||item.journaled!==true)throw Error("History unavailable");
    const {data:record,error:re}=await schema.from("warranty_records").select("id,revision")
      .eq("id",id).abortSignal(signal).maybeSingle();
    signal.throwIfAborted();
    if(re||!record||record.id!==id||!Number.isSafeInteger(record.revision)||record.revision<0)throw Error("History revision unavailable");
    return {scope:item.scope_key,trashedAt:item.trashed_at,revision:record.revision as number};
  }
  return {
    async list(id,signal){
      await checkUser(signal);
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error("Invalid item");
      const before=await snapshot(id,signal);
      const {data,error}=await schema.from("warranty_history").select("item_id,revision,actor_id,changed_at,changes")
        .eq("item_id",id).order("revision",{ascending:false}).limit(limit+1).abortSignal(signal);
      signal.throwIfAborted();
      if(error||!Array.isArray(data))throw Error("History unavailable");
      await checkUser(signal);
      const after=await snapshot(id,signal);
      if(before.scope!==after.scope||before.trashedAt!==after.trashedAt||before.revision!==after.revision)
        throw Error("History changed during loading");
      // A gap is an error, not a verified empty/complete timeline. The
      // fixture starts at revision zero and logs each committed transition.
      if(data.length!==Math.min(limit+1,after.revision)||
        data.some((row,index)=>row.item_id!==id||row.revision!==after.revision-index))throw Error("Incomplete history sequence");
      const rows=data.slice(0,limit);
      const complete=data.length<=limit;
      projectHistoryPage(rows,id,complete);
      return {rows,complete};
    }
  };
}
