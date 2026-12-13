/** Candidate server admission gate. Not connected to live paid endpoints.
 * All request attributes must come from the trusted, authenticated handler,
 * not client-supplied identity, plan, weights, or claimed payload length.
 * Reserve once before a billable call. There is deliberately no refund or
 * automatic retry: a failed transport can still have incurred a charge. */
export type ReceiptBudgetOperation="extract"|"summary"|"pilot"|"photo";
export type ReceiptBudgetRequest={
  actorId:string;
  householdId:string|null;
  requestId:string;
  operation:ReceiptBudgetOperation;
  payloadLength:number;
};
export type ReceiptBudgetReservation={status:"reserved";requestId:string;units:number}|{status:"denied"};
export type ReceiptBudgetResult<T>=
  |{status:"completed";value:T}
  |{status:"denied"|"unavailable"|"uncertain"};
export type ReceiptBudgetGateway=(request:ReceiptBudgetRequest)=>Promise<unknown>;

export async function runWithReceiptBudget<T>(
  request:ReceiptBudgetRequest,
  reserve:ReceiptBudgetGateway,
  runProvider:()=>Promise<T>,
  signal:AbortSignal,
):Promise<ReceiptBudgetResult<T>>{
  if(signal.aborted||!request.actorId||!request.requestId||
    !["extract","summary","pilot","photo"].includes(request.operation)||
    !Number.isSafeInteger(request.payloadLength)||request.payloadLength<1||
    (["pilot","photo"].includes(request.operation)?request.householdId!==null:!request.householdId)){
    return {status:"denied"};
  }
  let raw:unknown;
  try{raw=await reserve(request);}catch{return {status:"unavailable"};}
  if(signal.aborted)return {status:"unavailable"};
  if(!raw||typeof raw!=="object")return {status:"unavailable"};
  const result=raw as Record<string,unknown>;
  if(result["status"]==="denied")return {status:"denied"};
  if(result["status"]!=="reserved"||result["requestId"]!==request.requestId||
    typeof result["units"]!=="number"||!Number.isSafeInteger(result["units"])||result["units"]<1){
    return {status:"unavailable"};
  }
  try{
    const value=await runProvider();
    return signal.aborted?{status:"uncertain"}:{status:"completed",value};
  }catch{return {status:"uncertain"};}
}
