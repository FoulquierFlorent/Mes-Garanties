import { describe, expect, it, vi } from "vitest";
import { buildCommercialPatch, saveCommercialChanges, type CommercialSnapshot, type CommercialPatch } from "@/lib/commercial-warranty-save";
import type { CommercialTerm } from "@/lib/commercial-warranty";
import { readCommercialTerm } from "@/lib/commercial-warranty";
const original: CommercialSnapshot = {id:"test",revision:4,purchase_date:"2026-01-01",warranty_months:24,store_warranty_years:2,brand_warranty_years:3,warranty_details:{store:{contract_file:"contract.pdf",provider:"synthetic"},base:{start_date:"2026-02-01"},damage_theft_insurance:{contract_number:"fixture"}}};
const term: CommercialTerm={mode:"months",startDate:"2026-01-01",months:6};
const signal=()=>new AbortController().signal;
describe("candidate commercial term persistence",()=>{
  it("constructs a creation patch for multiple commercial terms without legacy fictitious expirations",()=>{
    const patch=buildCommercialPatch({}, {store:term,brand:{mode:"lifetime",startDate:"2026-01-01"}});
    expect(patch.store_warranty_years).toBeNull();
    expect(patch.brand_warranty_years).toBeNull();
    expect(patch.extension_warranty_years).toBeUndefined();
    expect(readCommercialTerm({...original,...patch},"store")).toEqual({state:"recorded",source:"custom",term});
  });
  it("retains contracts, insurance, legal fields and untouched warranty columns",()=>{
    const patch=buildCommercialPatch(original.warranty_details,{store:term});
    expect(patch.warranty_details["store"]).toEqual({contract_file:"contract.pdf",provider:"synthetic"});
    expect(patch.warranty_details["base"]).toEqual({start_date:"2026-02-01"});
    expect(patch.warranty_details["damage_theft_insurance"]).toEqual({contract_number:"fixture"});
    expect(patch.brand_warranty_years).toBeUndefined();
    expect(original.store_warranty_years).toBe(2);
  });
  it("rejects empty or invalid changes and attempts to modify legal warranty",()=>{
    expect(()=>buildCommercialPatch({},{})).toThrow();
    expect(()=>buildCommercialPatch({}, {store:{mode:"months",startDate:"2026-01-01",months:0}})).toThrow();
    expect(()=>buildCommercialPatch({}, {base:term} as never)).toThrow();
  });
  it("only confirms matching row, next revision and saved duration",async()=>{
    const cas=vi.fn(async (_id:string,_revision:number,patch:CommercialPatch)=>({...original,...patch,revision:5}));
    const result=await saveCommercialChanges({compareAndSet:cas},original,{store:term},signal());
    expect(result.status).toBe("saved");
    expect(cas).toHaveBeenCalledWith("test",4,expect.objectContaining({store_warranty_years:null}),expect.any(AbortSignal));
  });
  it("does not overwrite a concurrent change or retry automatically",async()=>{
    const cas=vi.fn(async()=>null);
    expect(await saveCommercialChanges({compareAndSet:cas},original,{store:term},signal())).toEqual({status:"conflict"});
    expect(cas).toHaveBeenCalledTimes(1);
  });
  it("treats a network error as uncertain, not as success or a retry",async()=>{
    const cas=vi.fn(async()=>{throw Error("response lost");});
    expect(await saveCommercialChanges({compareAndSet:cas},original,{store:term},signal())).toEqual({status:"unconfirmed"});
    expect(cas).toHaveBeenCalledTimes(1);
  });
  it("rejects a stale, unrelated or incomplete returned row",async()=>{
    for(const row of [{...original,revision:4},{...original,revision:5,id:"other"},{...original,revision:5}]){
      expect(await saveCommercialChanges({compareAndSet:async()=>row},original,{store:term},signal())).toEqual({status:"unconfirmed"});
    }
  });
  it("does not issue a write for an aborted session",async()=>{
    const c=new AbortController();c.abort();
    const cas=vi.fn(async()=>null);
    await expect(saveCommercialChanges({compareAndSet:cas},original,{store:term},c.signal)).rejects.toThrow();
    expect(cas).not.toHaveBeenCalled();
  });
});
