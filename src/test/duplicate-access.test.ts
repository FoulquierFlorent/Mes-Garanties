import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({getUser:vi.fn(),getSession:vi.fn(),membership:vi.fn(),query:vi.fn(),itemTable:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  auth:{getUser:mocks.getUser,getSession:mocks.getSession},
  from:(table:string)=>{
    if(table==="household_members")return {select:()=>({eq:()=>({eq:()=>({maybeSingle:mocks.membership})})})};
    mocks.itemTable();const q={eq:()=>q,is:()=>q,order:()=>q,limit:()=>q,abortSignal:mocks.query};return {select:()=>q};
  }
}}));
import {checkObjectDuplicates} from "@/lib/duplicate-access";
const draft={scope:{kind:"household",id:"h1"} as const,name:"Téléviseur",brand:"Marque",store:"Magasin",orderNumber:"FAC-123",purchaseDate:"2026-01-01",price:99};
const row={id:"item-1",name:draft.name,brand:draft.brand,store:draft.store,order_number:draft.orderNumber,purchase_date:draft.purchaseDate,price:99,description:null,user_id:"u2",household_id:"h1"};
const signal=()=>new AbortController().signal;
describe("duplicate lookup authorization",()=>{
  beforeEach(()=>{vi.resetAllMocks();mocks.getUser.mockResolvedValue({data:{user:{id:"u1"}},error:null});
    mocks.getSession.mockResolvedValue({data:{session:{user:{id:"u1"}}},error:null});mocks.membership.mockResolvedValue({data:{household_id:"h1"},error:null});mocks.query.mockResolvedValue({data:[row],error:null});});
  it("returns suggestions only in a verified current household",async()=>{
    expect((await checkObjectDuplicates("u1",draft,signal())).matches).toHaveLength(1);expect(mocks.membership).toHaveBeenCalledTimes(2);
  });
  it("rejects a revoked membership before any item read",async()=>{
    mocks.membership.mockResolvedValue({data:null,error:null});await expect(checkObjectDuplicates("u1",draft,signal())).rejects.toThrow("scope_changed");expect(mocks.itemTable).not.toHaveBeenCalled();
  });
  it("does not expose results if membership disappeared during read",async()=>{
    mocks.membership.mockResolvedValueOnce({data:{household_id:"h1"},error:null}).mockResolvedValueOnce({data:null,error:null});await expect(checkObjectDuplicates("u1",draft,signal())).rejects.toThrow("scope_changed");
  });
  it("rejects a changed local session and a wrong-scope response",async()=>{
    mocks.getSession.mockResolvedValueOnce({data:{session:{user:{id:"other"}}},error:null});await expect(checkObjectDuplicates("u1",draft,signal())).rejects.toThrow("session_changed");expect(mocks.itemTable).not.toHaveBeenCalled();
    mocks.query.mockResolvedValue({data:[{...row,household_id:"other"}],error:null});await expect(checkObjectDuplicates("u1",draft,signal())).rejects.toThrow("unexpected_scope");
  });
});
