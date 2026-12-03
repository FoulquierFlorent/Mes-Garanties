import { beforeEach, describe, expect, it, vi } from "vitest";

const admin = vi.hoisted(() => ({ getUserById: vi.fn(), updateUserById: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { auth: { admin } } }));
import { hasReceiptAiConsent, saveReceiptAiConsent } from "@/lib/receipt-ai-consent.server";

describe("account-scoped consent to remote document analysis", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("requires a fresh grant from protected metadata for the authenticated account", async () => {
    admin.getUserById
      .mockResolvedValueOnce({
        data: {
          user: {
            id: "one",
            user_metadata: { receipt_ai_consent: { revision: 1, granted: true } },
            app_metadata: {},
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          user: {
            id: "another",
            app_metadata: { receipt_ai_consent: { revision: 1, granted: true } },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          user: { id: "one", app_metadata: { receipt_ai_consent: { revision: 0, granted: true } } },
        },
      })
      .mockResolvedValueOnce({
        data: {
          user: { id: "one", app_metadata: { receipt_ai_consent: { revision: 1, granted: true } } },
        },
      })
      .mockResolvedValueOnce({
        data: {
          user: {
            id: "one",
            app_metadata: { receipt_ai_consent: { revision: 1, granted: false } },
          },
        },
      });
    for (const expected of [false, false, false, true, false])
      expect(await hasReceiptAiConsent("one")).toBe(expected);
  });

  it("records withdrawal only for that account and refuses an unconfirmed update", async () => {
    admin.updateUserById.mockResolvedValueOnce({ data: { user: { id: "one" } } });
    await expect(saveReceiptAiConsent("one", false)).resolves.toBe(false);
    expect(admin.updateUserById).toHaveBeenCalledWith("one", {
      app_metadata: {
        receipt_ai_consent: { revision: 1, granted: false, changedAt: expect.any(String) },
      },
    });
    admin.updateUserById.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("unavailable"),
    });
    await expect(saveReceiptAiConsent("one", true)).rejects.toThrow("receipt_ai_consent_not_saved");
  });
});
