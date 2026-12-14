// LOCAL ONLY. Read-only dependency review; never execute an erasure, choose
// a successor, transfer a subscription, or return household details.
const counts=["personal_items","personal_documents","related_households","current_shared","current_sole",
  "nonmember_with_members","no_remaining_members","created_households","all_shared_items","all_shared_documents",
  "attributed_shared_items","attributed_shared_documents","apple_rows","google_rows","checkout_rows",
  "actor_personal_files","actor_shared_files","actor_unresolved_files","ambiguous_personal_files",
  "external_item_history","external_document_history","external_maintenance","other_person_maintenance",
  "invitations","profiles","support_requests"];
const flags=["requiresSharedReview","requiresInventoryReview","requiresStoreReview","requiresInvitationReview","personalDocumentPhaseCandidate"];
export function createLocalAccountErasureReview({api,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
  return async(token,signal)=>{
    signal.throwIfAborted();
    const verified=await service.auth.getUser(token);
    signal.throwIfAborted();
    const user=verified.data.user;
    if(verified.error||!user?.id||!user.email?.endsWith("@example.test"))throw Error("Synthetic account required");
    const result=await service.schema("mg_document_bridge").rpc("review_account_erasure",{p_actor:user.id,p_verified_email:user.email});
    signal.throwIfAborted();
    if(result.error||!result.data||result.data.reviewOnly!==true||result.data.canEraseAccount!==false)throw Error("Review unavailable");
    const value=result.data;
    const projected={reviewOnly:true,canEraseAccount:false};
    for(const key of counts){
      if(!Number.isSafeInteger(value[key])||value[key]<0)throw Error("Invalid review count");
      projected[key]=value[key];
    }
    for(const key of flags){
      if(typeof value[key]!=="boolean")throw Error("Invalid review flag");
      projected[key]=value[key];
    }
    if(projected.current_shared+projected.current_sole+projected.nonmember_with_members+projected.no_remaining_members!==projected.related_households||
      projected.attributed_shared_items>projected.all_shared_items||projected.attributed_shared_documents>projected.all_shared_documents||
      projected.requiresStoreReview!==(projected.apple_rows+projected.google_rows+projected.checkout_rows>0)||
      (projected.personalDocumentPhaseCandidate&&(projected.requiresSharedReview||projected.requiresInventoryReview||projected.requiresStoreReview||projected.requiresInvitationReview)))
      throw Error("Inconsistent review");
    if(projected.requiresInvitationReview!==(projected.invitations>0))throw Error("Inconsistent invitation review");
    const fresh=await service.auth.getUser(token);
    signal.throwIfAborted();
    if(fresh.error||fresh.data.user?.id!==user.id||fresh.data.user.email!==user.email)throw Error("Identity changed");
    return projected;
  };
}


// A separate explicit membership action. Never call it automatically from
// the account review or infer the selected household from an invitation.
export function createLocalSimpleDeparture({api,service}){
  if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  return async({householdId,confirmation},token,signal)=>{
    if(confirmation!=="QUITTER"||typeof householdId!=="string"||!uuid.test(householdId))return {status:"denied",accountDeleted:false};
    signal.throwIfAborted();
    const verified=await service.auth.getUser(token);
    signal.throwIfAborted();
    const user=verified.data.user;
    if(verified.error||!user?.id||!user.email?.endsWith("@example.test"))throw Error("Synthetic account required");
    const result=await service.schema("mg_document_bridge").rpc("leave_simple_shared_household",
      {p_actor:user.id,p_verified_email:user.email,p_household:householdId});
    signal.throwIfAborted();
    if(result.error)throw Error("Departure not confirmed");
    if(result.data===null)return {status:"denied",accountDeleted:false};
    if(result.data.status!=="left"||result.data.householdId!==householdId||result.data.accountDeleted!==false)
      throw Error("Unexpected departure receipt");
    const fresh=await service.auth.getUser(token);
    signal.throwIfAborted();
    if(fresh.error||fresh.data.user?.id!==user.id||fresh.data.user.email!==user.email)throw Error("Departure not confirmed");
    return {status:"left",accountDeleted:false};
  };
}


// Both confirmations are separate Auth sessions. This local contract never
// accepts a client-provided source actor, inventory, paths or entitlement.
export function createLocalSharedHandoff({api,service}){
 if(process.env.GITHUB_ACTIONS!=="true"||process.env.MG_LOCAL_SCHEMA_BRIDGE!=="1"||
   !/^http:\/\/(?:127\.0\.0\.1|localhost):54321\/?$/.test(api))throw Error("Disposable loopback bridge required");
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 async function call(fn,request,token,signal){
   signal.throwIfAborted();
   const user=await service.auth.getUser(token);
   signal.throwIfAborted();
   if(user.error||!user.data.user?.id||!user.data.user.email?.endsWith("@example.test"))throw Error("Synthetic account required");
   const result=await service.schema("mg_document_bridge").rpc(fn,{p_actor:user.data.user.id,...request});
   signal.throwIfAborted();
   if(result.error)throw Error("Handoff not confirmed");
   const fresh=await service.auth.getUser(token);
   signal.throwIfAborted();
   if(fresh.error||fresh.data.user?.id!==user.data.user.id)throw Error("Identity changed");
   return result.data;
 }
 function projected(value,requestId,status){
   if(value===null)return {status:"denied",accountDeleted:false};
   if(value.status!==status||value.requestId!==requestId||value.accountDeleted!==false||
     !Number.isSafeInteger(value.items)||value.items<0||value.items>100||
     !Number.isSafeInteger(value.documents)||value.documents<0||value.documents>250||value.items+value.documents===0)
     throw Error("Unexpected handoff receipt");
   return {status,requestId,items:value.items,documents:value.documents,accountDeleted:false};
 }
 return {
   async prepare({requestId,householdId,recipientId,confirmation},token,signal){
     if(confirmation!=="CONFIER"||![requestId,householdId,recipientId].every(v=>typeof v==="string"&&uuid.test(v)))return {status:"denied",accountDeleted:false};
     return projected(await call("prepare_shared_handoff",{p_request:requestId,p_household:householdId,p_recipient:recipientId},token,signal),requestId,"pending");
   },
   async inspect(requestId,token,signal){
     if(!uuid.test(requestId))return {status:"denied",accountDeleted:false};
     return projected(await call("inspect_shared_handoff",{p_request:requestId},token,signal),requestId,"pending");
   },
   async accept({requestId,confirmation},token,signal){
     if(confirmation!=="ACCEPTER"||!uuid.test(requestId))return {status:"denied",accountDeleted:false};
     return projected(await call("accept_shared_handoff",{p_request:requestId},token,signal),requestId,"accepted");
   },
   async cancel(requestId,token,signal){
     if(!uuid.test(requestId))return false;
     return (await call("cancel_shared_handoff",{p_request:requestId},token,signal))===true;
   }
 };
}
