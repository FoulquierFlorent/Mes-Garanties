import { supabase } from "@/integrations/supabase/client";
import { findObjectDuplicates, type DuplicateObject, type DuplicateScope, type DuplicateCandidate } from "@/lib/duplicate-detection";
const MAX_ROWS=200;
export type DuplicateCheckResult={matches:DuplicateCandidate[];examined:number;complete:boolean};
async function requireScope(userId:string,scope:DuplicateScope,signal:AbortSignal){
  signal.throwIfAborted();
  const {data,error}=await supabase.auth.getUser();
  signal.throwIfAborted();
  if(error||data.user?.id!==userId)throw Error("session_changed");
  const session=await supabase.auth.getSession();
  signal.throwIfAborted();
  if(session.error||session.data.session?.user.id!==userId)throw Error("session_changed");
  if(scope.kind==="personal"){
    if(scope.id!==userId)throw Error("scope_changed");
  }else{
    const {data:membership,error:membershipError}=await supabase.from("household_members").select("household_id").eq("household_id",scope.id).eq("user_id",userId).maybeSingle();
    signal.throwIfAborted();
    if(membershipError||membership?.household_id!==scope.id)throw Error("scope_changed");
    const latest=await supabase.auth.getSession();
    signal.throwIfAborted();
    if(latest.error||latest.data.session?.user.id!==userId)throw Error("session_changed");
  }
}
/** Explicit, bounded, authenticated read only. The scope comes from the
 * current user's app context, never a service-role key. Recheck membership
 * and identity before presenting any results. */
export async function checkObjectDuplicates(userId:string,draft:DuplicateObject,signal:AbortSignal):Promise<DuplicateCheckResult>{
  if(!userId||!draft.scope.id)throw Error("scope_missing");
  await requireScope(userId,draft.scope,signal);
  let query=supabase.from("items").select("id,name,brand,store,price,purchase_date,order_number,description,user_id,household_id");
  if(draft.scope.kind==="household")query=query.eq("household_id",draft.scope.id);
  else query=query.is("household_id",null).eq("user_id",userId);
  const {data,error}=await query.order("id",{ascending:true}).limit(MAX_ROWS+1).abortSignal(signal);
  signal.throwIfAborted();
  if(error||!data)throw Error("duplicate_listing_failed");
  await requireScope(userId,draft.scope,signal);
  const rows=data.slice(0,MAX_ROWS);
  // A row outside the requested scope indicates a faulty query or stale state:
  // do not display even otherwise-valid matches.
  if(rows.some(row=>draft.scope.kind==="household"?row.household_id!==draft.scope.id:row.household_id!==null||row.user_id!==userId))throw Error("unexpected_scope");
  const candidates:DuplicateObject[]=rows.map(row=>({id:row.id,scope:draft.scope,name:row.name,brand:row.brand,store:row.store,price:row.price,purchaseDate:row.purchase_date,orderNumber:row.order_number,description:row.description}));
  return {matches:findObjectDuplicates(draft,candidates),examined:rows.length,complete:data.length<=MAX_ROWS};
}
