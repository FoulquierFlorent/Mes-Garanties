import {describe,expect,it,vi} from "vitest";
import {runWithReceiptBudget,type ReceiptBudgetRequest} from "@/lib/receipt-budget-gate.server";
const request:ReceiptBudgetRequest={actorId:"user",householdId:"household",requestId:"request",operation:"extract",payloadLength:100};
const allowed={status:"reserved",requestId:"request",units:2};
const signal=()=>new AbortController().signal;
describe("candidate paid receipt admission gate",()=>{
  it("only calls the provider after an exact confirmed reservation",async()=>{
    const order:string[]=[];
    const reserve=vi.fn(async()=>{order.push("reserved");return allowed;});
    const provider=vi.fn(async()=>{order.push("provider");return "test";});
    expect(await runWithReceiptBudget(request,reserve,provider,signal())).toEqual({status:"completed",value:"test"});
    expect(order).toEqual(["reserved","provider"]);
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("does not call the provider when reservation is denied or unavailable",async()=>{
    const provider=vi.fn(async()=>true);
    expect(await runWithReceiptBudget(request,async()=>({status:"denied"}),provider,signal())).toEqual({status:"denied"});
    expect(await runWithReceiptBudget(request,async()=>{throw Error("network");},provider,signal())).toEqual({status:"unavailable"});
    expect(provider).not.toHaveBeenCalled();
  });
  it("refuses malformed reservations, wrong IDs or units",async()=>{
    const provider=vi.fn(async()=>true);
    for(const result of [null,{}, {...allowed,requestId:"other"}, {...allowed,units:0},{...allowed,units:1.5}]){
      expect(await runWithReceiptBudget(request,async()=>result,provider,signal())).toEqual({status:"unavailable"});
    }
    expect(provider).not.toHaveBeenCalled();
  });
  it("does not retry or refund when a provider call may have been charged",async()=>{
    const provider=vi.fn(async()=>{throw Error("timeout");});
    const reserve=vi.fn(async()=>allowed);
    expect(await runWithReceiptBudget(request,reserve,provider,signal())).toEqual({status:"uncertain"});
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("does not start a provider call after cancellation while reserving",async()=>{
    const c=new AbortController();
    const provider=vi.fn(async()=>true);
    expect(await runWithReceiptBudget(request,async()=>{c.abort();return allowed;},provider,c.signal)).toEqual({status:"unavailable"});
    expect(provider).not.toHaveBeenCalled();
  });
  it("uses the same reservation gate for the separately entitled photo pilot",async()=>{
    const provider=vi.fn(async()=>["synthetic"]);
    const photo={...request,operation:"photo" as const,householdId:null};
    expect(await runWithReceiptBudget(photo,async()=>allowed,provider,signal())).toEqual({status:"completed",value:["synthetic"]});
    expect(await runWithReceiptBudget(photo,async()=>({status:"denied"}),provider,signal())).toEqual({status:"denied"});
    expect(await runWithReceiptBudget({...photo,householdId:"household"},async()=>allowed,provider,signal())).toEqual({status:"denied"});
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid trusted input before contacting either gateway",async()=>{
    const reserve=vi.fn(async()=>allowed), provider=vi.fn(async()=>true);
    for(const r of [{...request,payloadLength:0},{...request,payloadLength:1.2},{...request,householdId:null},{...request,operation:"pilot" as const}]){
      expect(await runWithReceiptBudget(r,reserve,provider,signal())).toEqual({status:"denied"});
    }
    expect(reserve).not.toHaveBeenCalled();expect(provider).not.toHaveBeenCalled();
  });
});
