import {describe,expect,it} from "vitest";
import {createHash} from "node:crypto";
import {createReceiptAnalysisMemory,fingerprintPreparedReceipt,RECEIPT_MEMORY_TTL_MS} from "@/lib/receipt-analysis-memory";
const key=(n:number)=>n.toString(16).repeat(64);
const fields={name:"Aspirateur",price:"99.00"};
describe("scanner-local remote result memory",()=>{
  it("returns independent copies and isolates accounts",()=>{
    const memory=createReceiptAnalysisMemory();
    const generation=memory.generation();
    memory.put("a",key(1),generation,fields);
    const result=memory.get("a",key(1),generation)!;
    result.name="Changed";
    expect(memory.get("a",key(1),generation)).toEqual(fields);
    expect(memory.get("b",key(1),generation)).toBeNull();
    expect(memory.get("a",key(2),generation)).toBeNull();
  });
  it("expires entries and bounds their number",()=>{
    let time=0;
    const memory=createReceiptAnalysisMemory(()=>time);
    const generation=memory.generation();
    for(let i=1;i<=4;i++)memory.put("a",key(i),generation,fields);
    expect(memory.get("a",key(1),generation)).toBeNull();
    expect(memory.get("a",key(4),generation)).toEqual(fields);
    time=RECEIPT_MEMORY_TTL_MS;
    expect(memory.get("a",key(4),generation)).toBeNull();
  });
  it("invalidates old operations and refuses to store incomplete results",()=>{
    const memory=createReceiptAnalysisMemory();
    const old=memory.generation();
    memory.put("a",key(1),old,fields);
    memory.invalidate();
    const fresh=memory.generation();
    memory.put("a",key(1),old,fields);
    memory.put("a",key(2),fresh,{price:"1.00"});
    expect(memory.get("a",key(1),fresh)).toBeNull();
    expect(memory.get("a",key(2),fresh)).toBeNull();
    memory.put("a",key(3),fresh,fields);
    memory.forget("a",key(3));
    expect(memory.get("a",key(3),fresh)).toBeNull();
  });
  it("does not share memory between scanner instances",()=>{
    const a=createReceiptAnalysisMemory(),b=createReceiptAnalysisMemory();
    a.put("user",key(1),a.generation(),fields);
    expect(b.get("user",key(1),b.generation())).toBeNull();
  });
  it("hashes prepared bytes deterministically and refuses unavailable crypto",async()=>{
    const digest=async(bytes:Uint8Array<ArrayBuffer>)=>Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer;
    const a=await fingerprintPreparedReceipt("data:image/jpeg;base64,YQ==",digest);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(await fingerprintPreparedReceipt("data:image/jpeg;base64,YQ==",digest)).toBe(a);
    expect(await fingerprintPreparedReceipt("data:image/jpeg;base64,Yg==",digest)).not.toBe(a);
    expect(await fingerprintPreparedReceipt("data:image/jpeg;base64,YQ==",async()=>{throw Error("unsupported");})).toBeNull();
  });
});
