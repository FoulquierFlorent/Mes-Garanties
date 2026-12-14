import { describe, it, expect, vi } from "vitest";
const mocks=vi.hoisted(()=>({from:vi.fn(),storageFrom:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:mocks.from,storage:{from:mocks.storageFrom}}}));
import { deleteItemWithFiles } from "@/lib/item-deletion";

describe("Lot A: fail closed until an atomic server removal exists",()=>{
  it("refuses direct removal even when a caller assumes the item is empty",async()=>{
    expect(await deleteItemWithFiles("objet-1")).toEqual({deleted:false,reason:"safe_removal_unavailable"});
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.storageFrom).not.toHaveBeenCalled();
  });
  it("does not perform any remote mutation when concurrent removal calls arrive",async()=>{
    const result=await Promise.all(Array.from({length:10},()=>deleteItemWithFiles("objet-1")));
    expect(result.every(r=>!r.deleted&&r.reason==="safe_removal_unavailable")).toBe(true);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.storageFrom).not.toHaveBeenCalled();
  });
  it("does not accept an invalid identifier as an alternative removal path",async()=>{
    expect(await deleteItemWithFiles("")).toEqual({deleted:false,reason:"safe_removal_unavailable"});
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.storageFrom).not.toHaveBeenCalled();
  });
});
