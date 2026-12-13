import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), in: vi.fn(), list: vi.fn(), download: vi.fn(), build: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: mocks.getUser, getSession: mocks.getSession },
  from: () => ({ select: () => ({ in: mocks.in }) }),
  storage: { from: () => ({ list: mocks.list, download: mocks.download }) },
} }));
vi.mock("@/lib/document-backup", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/document-backup")>();
  return { ...actual, buildDocumentBackup: mocks.build };
});
import { prepareDocumentBackup, validateBackupAccess } from "@/lib/document-backup-access";
describe("autorisation de la copie de secours", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } }, error: null });
    mocks.in.mockResolvedValue({ data: [{ id: "item-1" }], error: null });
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
    mocks.in.mockResolvedValueOnce({ data: [{ id: "item-1" }], error: null }).mockResolvedValueOnce({ data: [], error: null });
    await expect(prepareDocumentBackup(["item-1"])).rejects.toMatchObject({ code: "access" });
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
