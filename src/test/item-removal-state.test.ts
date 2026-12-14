import { describe, expect, it, vi } from "vitest";
import { isItemRemoved, requestItemRemoval, supportsItemRemoval } from "@/lib/item-removal";

const item = { id:"i1",user_id:"u1",household_id:null,removed_at:null,removal_revision:0 };
const timestamp = "2026-12-14T14:00:00Z";
function client(data: unknown, after = "u1") {
  const getSession = vi.fn()
    .mockResolvedValueOnce({data:{session:{user:{id:"u1"}}},error:null})
    .mockResolvedValueOnce({data:{session:{user:{id:after}}},error:null});
  const rpc = vi.fn().mockResolvedValue({data,error:null});
  return {auth:{getSession},rpc};
}
describe("reversible item removal",()=>{
  it("only enables valid server removal metadata; older schema remains non-destructive",()=>{
    expect(supportsItemRemoval(item)).toBe(true);
    expect(supportsItemRemoval({id:"i1",user_id:"u1",household_id:null})).toBe(false);
    expect(supportsItemRemoval({...item,removal_revision:-1})).toBe(false);
    expect(supportsItemRemoval({...item,removed_at:"invalid"})).toBe(false);
    expect(isItemRemoved(item)).toBe(false);
    expect(isItemRemoved({...item,removed_at:timestamp})).toBe(true);
  });
  it("uses only the RPC with the expected scope and revision",async()=>{
    const api=client({id:"i1",revision:1,removedAt:timestamp});
    await expect(requestItemRemoval(api,item,"u1",true)).resolves.toEqual({id:"i1",revision:1,removedAt:timestamp});
    expect(api.rpc).toHaveBeenCalledOnce();
    expect(api.rpc).toHaveBeenCalledWith("change_item_removal_state",{p_item:"i1",p_owner:"u1",p_household:null,p_revision:0,p_remove:true});
  });
  it("restores only a confirmed newer revision",async()=>{
    const api=client({id:"i1",revision:2,removedAt:null});
    await expect(requestItemRemoval(api,{...item,removed_at:timestamp,removal_revision:1},"u1",false)).resolves.toEqual({id:"i1",revision:2,removedAt:null});
  });
  it.each([null,{id:"other",revision:1,removedAt:timestamp},{id:"i1",revision:0,removedAt:timestamp},{id:"i1",revision:1,removedAt:null}])("rejects unconfirmed result %j without retry",async result=>{
    const api=client(result);
    await expect(requestItemRemoval(api,item,"u1",true)).rejects.toThrow("removal_unconfirmed");
    expect(api.rpc).toHaveBeenCalledOnce();
  });
  it("does not mutate when the expected session has changed",async()=>{
    const api=client({id:"i1",revision:1,removedAt:timestamp});
    await expect(requestItemRemoval(api,item,"different",true)).rejects.toThrow("removal_session_changed");
    expect(api.rpc).not.toHaveBeenCalled();
  });
  it("does not report success when the session changes after the mutation",async()=>{
    const api=client({id:"i1",revision:1,removedAt:timestamp},"other");
    await expect(requestItemRemoval(api,item,"u1",true)).rejects.toThrow("removal_unconfirmed");
    expect(api.rpc).toHaveBeenCalledOnce();
  });
  it("refuses a second removal of a removed item without touching the backend",async()=>{
    const api=client(null);
    await expect(requestItemRemoval(api,{...item,removed_at:timestamp,removal_revision:1},"u1",true)).rejects.toThrow("removal_unavailable");
    expect(api.rpc).not.toHaveBeenCalled();
  });
});
