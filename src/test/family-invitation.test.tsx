import React from "react";
import { render } from "@react-email/render";
import { beforeEach, expect, it, vi } from "vitest";
import { template } from "@/lib/email-templates/family-invitation";
import { sendFamilyInvitation } from "@/lib/family-invitation.functions";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: send }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      inputValidator: (schema: { parse: (value: unknown) => unknown }) => ({
        handler: (fn: (value: unknown) => unknown) => (context: unknown, data: unknown) =>
          fn({ context, data: schema.parse(data) }),
      }),
    }),
  }),
}));

const id = "054df0cc-c652-4cc7-844e-20e16342b473";
const token = "0518d51c-25fe-490b-85b5-09346483ca39";
const row = {
  id,
  token,
  email: "invite@example.org",
  household_id: "home",
  expires_at: "2099-01-02T18:00:00Z",
};
const query = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};
const rpc = vi.fn();
const getUser = vi.fn();
const context = { userId: "owner", supabase: { from: () => query, rpc, auth: { getUser } } };
const call = sendFamilyInvitation as unknown as (
  ctx: unknown,
  data: unknown,
) => Promise<{ sent: boolean }>;
beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "owner", email_confirmed_at: "2026-01-01" } } });
  query.maybeSingle.mockResolvedValue({ data: row });
  rpc.mockResolvedValue({ data: "famille" });
  send.mockResolvedValue({ sent: true });
});

it("renders a French invitation in HTML and plain text with a fixed destination", async () => {
  expect(template.subject).toContain("Invitation à rejoindre un foyer");
  for (const plainText of [false, true]) {
    const body = await render(
      <template.component token={token} deadline="2 janvier 2099" />,
      plainText ? { plainText: true } : {},
    );
    expect(body).toContain("https://mesgaranties.com/invitation/" + token);
    expect(body).toContain("2 janvier 2099");
    expect(body).toContain("Rejoindre le foyer");
    expect(body).not.toContain("Confirm your signup");
  }
});
it("sends once to the stored address for an unsent owner invitation", async () => {
  expect(await call(context, { id })).toEqual({ sent: true });
  expect(query.eq).toHaveBeenCalledWith("invited_by", "owner");
  expect(query.eq).toHaveBeenCalledWith("status", "pending");
  expect(query.is).toHaveBeenCalledWith("last_sent_at", null);
  expect(send).toHaveBeenCalledExactlyOnceWith("family-invitation", row.email, {
    templateData: { token, deadline: expect.stringContaining("19:00") },
    idempotencyKey: "family-invitation-" + id,
  });
});
it("rejects recipient overrides, expired or invisible records and inactive plans", async () => {
  expect(() => call(context, { id, email: "other@example.org" })).toThrow();
  query.maybeSingle
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: { ...row, expires_at: "2001-01-01" } });
  expect((await call(context, { id })).sent).toBe(false);
  expect((await call(context, { id })).sent).toBe(false);
  rpc.mockResolvedValue({ data: "solo" });
  expect((await call(context, { id })).sent).toBe(false);
  expect(send).not.toHaveBeenCalled();
});
it("does not fall back to a signup email when delivery is suppressed", async () => {
  send.mockResolvedValue({ sent: false });
  expect(await call(context, { id })).toEqual({ sent: false });
  expect(send).toHaveBeenCalledOnce();
});
