import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), in: vi.fn(), memberships: vi.fn(), membershipEq: vi.fn(), list: vi.fn(), download: vi.fn(), build: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: mocks.getUser, getSession: mocks.getSession },
  from: (table: string) => ({ select: () => table === "household_members" ? { eq: mocks.membershipEq } : { in: mocks.in } }),
  storage: { from: () => ({ list: mocks.list, download: mocks.download }) },
} }));
vi.mock("@/lib/document-backup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/document-backup")>();
  return { ...actual, buildDocumentBackup: mocks.build };
});
import { prepareDocumentBackup, validateBackupAccess } from "@/lib/document-backup-access";
const personal = {id:"item-1",user_id:"user-1",household_id:null};
const shared = {...personal,household_id:"household-1"};
describe("autorisation de la copie de secours", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } }, error: null });
    mocks.in.mockResolvedValue({ data: [personal], error: null });
    mocks.membershipEq.mockReturnValue({ in: mocks.memberships });
    mocks.memberships.mockResolvedValue({data:[{household_id:"household-1"}],error:null});
    mocks.build.mockResolvedValue({ blob: new Blob(["zip"]), fileCount: 0, sourceBytes: 0 });
  });
  it("checks current access again after preparing", async () => {
    const result = await prepareDocumentBackup(["item-1"]);
    expect(result.userId).toBe("user-1");
    expect(mocks.getUser).toHaveBeenCalledTimes(2);
    expect(mocks.in).toHaveBeenCalledTimes(2);
    expect(mocks.in).toHaveBeenCalledWith("id", ["item-1"]);
  });
  it("refuses missing item even if the UI previously displayed it", async () => {
    mocks.in.mockResolvedValue({ data: [], error: null });
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({ code: "access" });
    expect(mocks.build).not.toHaveBeenCalled();
  });
  it("refuses access lost during preparation", async () => {
    mocks.in.mockResolvedValueOnce({ data: [personal], error: null }).mockResolvedValueOnce({ data: [], error: null });
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({ code: "access" });
  });
  it("refuses a former household member even when the legacy item policy returns their item", async () => {
    mocks.in.mockResolvedValue({data:[shared],error:null});
    mocks.memberships.mockResolvedValue({data:[],error:null});
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({code:"access"});
    expect(mocks.membershipEq).toHaveBeenCalledWith("user_id","user-1");
    expect(mocks.memberships).toHaveBeenCalledWith("household_id",["household-1"]);
    expect(mocks.build).not.toHaveBeenCalled();
  });
  it("checks explicit current membership and preserves the exact scope snapshot", async () => {
    mocks.in.mockResolvedValue({data:[shared],error:null});
    const result=await prepareDocumentBackup(["item-1"]);
    expect(result.scopes).toEqual([shared]);
    expect(mocks.memberships).toHaveBeenCalledTimes(2);
  });
  it("refuses an item that changes household during archive preparation even if still readable",async()=>{
    mocks.in.mockResolvedValueOnce({data:[shared],error:null}).mockResolvedValueOnce({data:[personal],error:null});
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({code:"access"});
  });
  it("refuses stale selection and a prepared archive whose ownership changed",async()=>{
    mocks.in.mockResolvedValue({data:[shared],error:null});
    await expect(prepareDocumentBackup(["item-1"],{expected:[personal]})).rejects.toMatchObject({code:"access"});
    expect(mocks.build).not.toHaveBeenCalled();
    mocks.in.mockResolvedValue({data:[{...shared,user_id:"another"}],error:null});
    await expect(validateBackupAccess("user-1",["item-1"],undefined,[shared])).rejects.toMatchObject({code:"access"});
  });
  it("refuses foreign personal items and an unavailable membership lookup",async()=>{
    mocks.in.mockResolvedValue({data:[{...personal,user_id:"another"}],error:null});
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({code:"access"});
    mocks.in.mockResolvedValue({data:[shared],error:null});
    mocks.memberships.mockResolvedValue({data:null,error:new Error("offline")});
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({code:"access"});
  });
  it("does not release an archive to a different account", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-2" } }, error: null });
    await expect(validateBackupAccess("user-1", ["item-1"])).rejects.toMatchObject({ code: "access" });
    expect(mocks.in).not.toHaveBeenCalled();
  });
  it("refuses an authenticated user whose local session has changed", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-2" } } }, error: null });
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({ code: "access" });
    expect(mocks.in).not.toHaveBeenCalled();
  });
});
