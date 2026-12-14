import {beforeEach,describe,expect,it,vi} from "vitest";
import type {Item} from "@/lib/items";
const m=vi.hoisted(()=>({getUser:vi.fn(),getSession:vi.fn(),access:vi.fn(),read:vi.fn(),write:vi.fn(),patch:vi.fn(),eq:vi.fn(),is:vi.fn(),filter:vi.fn()}));
vi.mock("@/lib/document-backup-access",()=>({validateBackupAccess:m.access}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  auth:{getUser:m.getUser,getSession:m.getSession},
  from:()=>{
    const q={eq:(...args:unknown[])=>{m.eq(...args);return q;},is:(...args:unknown[])=>{m.is(...args);return q;},
      filter:(...args:unknown[])=>{m.filter(...args);return q;},select:()=>({maybeSingle:m.write})};
    return {select:()=>({eq:()=>({maybeSingle:m.read})}),update:(patch:unknown)=>{m.patch(patch);return q;}};
  }
}}));
import {saveCheckedItem,mergeWarrantyDetail,sameItemValue} from "@/lib/checked-item-edit";
const original={id:"item-1",user_id:"user-1",household_id:null,return_status:"sent",return_sent_date:"2026-01-01",warranty_details:{store:{provider:"private contract note"}}} as unknown as Item;
describe("confirmed legacy item writes",()=>{
  beforeEach(()=>{vi.resetAllMocks();m.getUser.mockResolvedValue({data:{user:{id:"user-1"}},error:null});
    m.getSession.mockResolvedValue({data:{session:{user:{id:"user-1"}}},error:null});
    m.access.mockResolvedValue(undefined);m.read.mockResolvedValue({data:original,error:null});
    m.write.mockResolvedValue({data:{...original,return_status:"refunded"},error:null});});
  it("uses expected scalar state and scope and confirms returned row",async()=>{
    await saveCheckedItem(original,{return_status:"refunded"},["return_sent_date"]);
    expect(m.eq).toHaveBeenCalledWith("id","item-1");expect(m.eq).toHaveBeenCalledWith("user_id","user-1");
    expect(m.is).toHaveBeenCalledWith("household_id",null);
    expect(m.filter).toHaveBeenCalledWith("return_status","eq","sent");
    expect(m.filter).toHaveBeenCalledWith("return_sent_date","eq","2026-01-01");
    expect(m.access).toHaveBeenCalledTimes(2);
  });
  it("refuses an already changed draft before writing",async()=>{
    m.read.mockResolvedValue({data:{...original,return_status:"replaced"},error:null});
    await expect(saveCheckedItem(original,{return_status:"refunded"})).rejects.toMatchObject({code:"changed"});
    expect(m.patch).not.toHaveBeenCalled();
  });
  it("does not claim success after no row, RLS or unexpected returned value",async()=>{
    m.write.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:original,error:null});
    await expect(saveCheckedItem(original,{return_status:"refunded"})).rejects.toMatchObject({code:"unconfirmed"});
    await expect(saveCheckedItem(original,{return_status:"refunded"})).rejects.toMatchObject({code:"unconfirmed"});
  });
  it("refuses loss of current rights before any write",async()=>{
    m.access.mockRejectedValue(Error("revoked"));
    await expect(saveCheckedItem(original,{return_status:"refunded"})).rejects.toMatchObject({code:"access"});
    expect(m.patch).not.toHaveBeenCalled();
  });
  it("compares JSON without placing private text in URL filters",async()=>{
    const patch={warranty_details:mergeWarrantyDetail(original.warranty_details,"store",{provider:"new private value"})};
    m.write.mockResolvedValue({data:{...original,...patch},error:null});
    await saveCheckedItem(original,patch);
    expect(m.filter).not.toHaveBeenCalled();
    expect(JSON.stringify(m.eq.mock.calls)).not.toContain("private");
    expect(sameItemValue({b:2,a:1},{a:1,b:2})).toBe(true);
    expect(sameItemValue([1,2],[2,1])).toBe(false);
  });
  it("preserves unrelated and unknown contract fields and refuses malformed details",()=>{
    expect(mergeWarrantyDetail({store:{provider:"old",historic:1},other:{text:"x"}},"store",{provider:"new"})).toEqual({store:{provider:"new",historic:1},other:{text:"x"}});
    expect(()=>mergeWarrantyDetail({store:"invalid"},"store",{provider:"new"})).toThrow();
  });
});
