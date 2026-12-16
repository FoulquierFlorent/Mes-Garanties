import { describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { revokeAppleSignIn } from "@/lib/apple-sign-in-revocation.server";
import { assertAppleStoreAccess } from "@/lib/apple-subscriptions.server";
import { STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";

const clientId = "test.services.id";
const env = { APPLE_SIGN_IN_CLIENT_ID: clientId, APPLE_SIGN_IN_CLIENT_SECRET: "test-secret" };
const userId = "00000000-0000-4000-8000-000000000001";
const user: User = {
  id: userId,
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00Z",
  user_metadata: {},
  app_metadata: { providers: ["apple"] },
  identities: [
    {
      id: "linked-apple-subject",
      identity_id: "00000000-0000-4000-8000-000000000002",
      user_id: userId,
      provider: "apple",
      identity_data: { sub: "linked-apple-subject" },
    },
  ],
};

function exchangeResponse(subject: string, audience = clientId) {
  const payload = btoa(
    JSON.stringify({
      iss: "https://appleid.apple.com",
      aud: audience,
      sub: subject,
      exp: Math.floor(Date.now() / 1000) + 60,
    }),
  );
  return Response.json({ id_token: `header.${payload}.signature` });
}

describe("Sign in with Apple account deletion", () => {
  it("checks the grant against Apple and revokes only the linked account's token", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(exchangeResponse("linked-apple-subject"))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await revokeAppleSignIn(user, "test-grant", env, request)).toBe("revoked");
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://appleid.apple.com/auth/token",
      "https://appleid.apple.com/auth/revoke",
    ]);
    const body = request.mock.calls[1]?.[1]?.body as URLSearchParams;
    expect(body.get("token")).toBe("test-grant");
    expect(body.get("token_type_hint")).toBe("refresh_token");
  });

  it("rejects a redirect without forwarding the grant", async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 307, headers: { Location: "https://example.invalid/blocked" } }),
    );
    expect(await revokeAppleSignIn(user, "test-grant", env, request)).toBe("manual");
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "https://appleid.apple.com/auth/token",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("does not revoke a grant linked to a different Apple account or application", async () => {
    for (const response of [
      exchangeResponse("other-subject"),
      exchangeResponse("linked-apple-subject", "other.service"),
    ]) {
      const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
      expect(await revokeAppleSignIn(user, "test-grant", env, request)).toBe("manual");
      expect(request).toHaveBeenCalledTimes(1);
    }
  });

  it("offers manual revocation without blocking deletion if the grant or configuration is missing", async () => {
    const request = vi.fn<typeof fetch>();
    expect(await revokeAppleSignIn(user, undefined, env, request)).toBe("manual");
    expect(await revokeAppleSignIn(user, "test-grant", {}, request)).toBe("manual");
    expect(
      await revokeAppleSignIn(
        { ...user, identities: [], app_metadata: {} },
        "test-grant",
        env,
        request,
      ),
    ).toBe("not_linked");
    expect(request).not.toHaveBeenCalled();
  });
});

describe("Apple Sandbox checkout", () => {
  const staging = {
    SUPABASE_URL: STAGING_SUPABASE_URL,
    STORE_REVIEW_SUPABASE_URL: STAGING_SUPABASE_URL,
  };
  const sandbox = {
    ...staging,
    APPLE_STORE_ENVIRONMENT: "Sandbox",
    APPLE_STORE_SANDBOX_ENABLED: "true",
    STORE_REVIEW_USER_IDS: user.id,
  };

  it("allows the named tester only on the dedicated instance", () => {
    expect(() => assertAppleStoreAccess(user.id, sandbox)).not.toThrow();
    expect(() => assertAppleStoreAccess("another-user", sandbox)).toThrow(
      "apple_store_sandbox_access_refused",
    );
    expect(() =>
      assertAppleStoreAccess(user.id, { ...sandbox, SUPABASE_URL: "https://other.supabase.co" }),
    ).toThrow("apple_store_sandbox_access_refused");
  });

  it("refuses real Apple billing from the staging database", () => {
    expect(() => assertAppleStoreAccess(user.id, staging)).toThrow(
      "apple_store_sandbox_access_refused",
    );
  });

  it.each([undefined, "false"])("requires explicit server opt-in when the switch is %s", (enabled) => {
    expect(() => assertAppleStoreAccess(user.id, { ...sandbox, APPLE_STORE_SANDBOX_ENABLED: enabled }))
      .toThrow("apple_store_sandbox_access_refused");
  });

  it("keeps production Apple billing available independently of the Sandbox switch", () => {
    expect(assertAppleStoreAccess(user.id, {
      SUPABASE_URL: "https://production.supabase.co",
      APPLE_STORE_ENVIRONMENT: "Production",
    })).toBe("Production");
  });
});
