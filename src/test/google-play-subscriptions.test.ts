import { describe, expect, it, vi } from "vitest";
import { assertGooglePlayStagingTester, canReplaceGooglePlaySubscription, googlePlayAccountReference, readGooglePlaySubscription } from "../lib/google-play-subscriptions.server";

const account = "a".repeat(64);
const expiryTime = "2026-12-30T00:00:00Z";
const now = Date.parse("2026-11-30T12:00:00Z");

function response(subscriptionState = "SUBSCRIPTION_STATE_ACTIVE", expires = expiryTime) {
  return {
    subscriptionState,
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
    externalAccountIdentifiers: { obfuscatedExternalAccountId: account },
    lineItems: [{ productId: "famille", expiryTime: expires, offerDetails: { basePlanId: "yearly" } }],
  };
}

describe("Google Play subscription verification", () => {
  it("only replaces a confirmed, unexpired Play subscription with matching household rights", () => {
    const read = (input: Partial<ReturnType<typeof response>> = {}) =>
      readGooglePlaySubscription({
        ...response(), acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED", ...input,
      }, account, now)!;
    expect(canReplaceGooglePlaySubscription(read(), "famille", "test-user", now)).toBe(true);
    expect(canReplaceGooglePlaySubscription(read(), "titane", "test-user", now)).toBe(false);
    expect(canReplaceGooglePlaySubscription(read({ subscriptionState: "SUBSCRIPTION_STATE_ON_HOLD" }), "famille", "test-user", now)).toBe(false);
    expect(canReplaceGooglePlaySubscription(read({ acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING" }), "famille", "test-user", now)).toBe(false);
    expect(canReplaceGooglePlaySubscription(read(), "famille", "test-user", Date.parse(expiryTime))).toBe(false);
  });

  it("reads plan and period from the response and checks account ownership", () => {
    expect(readGooglePlaySubscription(response(), account, now)).toMatchObject({
      plan: "famille", period: "yearly", active: true, acknowledged: false,
    });
    expect(readGooglePlaySubscription(response(), "b".repeat(64), now)).toBeNull();
  });

  it("uses the store's purchase start time and leaves missing evidence unresolved", () => {
    const startTime = "2026-11-29T12:15:00Z";
    expect(readGooglePlaySubscription({ ...response(), startTime }, account, now)?.purchasedAt)
      .toBe(Date.parse(startTime));
    expect(readGooglePlaySubscription(response(), account, now)?.purchasedAt).toBeUndefined();
  });

  it("keeps a cancelled subscription active until expiration and blocks held purchases", () => {
    expect(readGooglePlaySubscription(response("SUBSCRIPTION_STATE_CANCELED"), account, now)?.active).toBe(true);
    expect(readGooglePlaySubscription(response("SUBSCRIPTION_STATE_CANCELED", "2026-11-29T00:00:00Z"), account, now)?.active).toBe(false);
    expect(readGooglePlaySubscription(response("SUBSCRIPTION_STATE_ON_HOLD"), account, now)?.active).toBe(false);
  });

  it("does not allow test purchases to grant production rights", () => {
    expect(readGooglePlaySubscription({ ...response(), testPurchase: {} }, account, now))
      .toMatchObject({ isTest: true, active: false });
  });

  it("rejects unknown base plans", () => {
    const invalid = response();
    invalid.lineItems[0]!.offerDetails.basePlanId = "prepaid";
    expect(readGooglePlaySubscription(invalid, account, now)).toBeNull();
  });

  it("scopes the obfuscated account reference to both the purchaser and the household", async () => {
    vi.stubEnv("GOOGLE_PLAY_ACCOUNT_REFERENCE_KEY", "a".repeat(32));
    try {
      const reference = await googlePlayAccountReference("user", "household");
      expect(reference).toMatch(/^[a-f0-9]{64}$/);
      expect(await googlePlayAccountReference("user", "household")).toBe(reference);
      expect(await googlePlayAccountReference("user", "other")).not.toBe(reference);
      expect(await googlePlayAccountReference("other", "household")).not.toBe(reference);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it("opens staging checkout only for a configured license tester on the isolated database", () => {
  const url = "https://suavbysbjsrfjwwolrnt.supabase.co";
  const env = {
    SUPABASE_URL: url, STORE_REVIEW_SUPABASE_URL: url, GOOGLE_PLAY_TEST_ONLY: "true",
    GOOGLE_PLAY_LICENSE_TEST_USER_IDS: "test-user", STORE_REVIEW_USER_IDS: "test-user",
    GOOGLE_PLAY_ACCOUNT_REFERENCE_KEY: "x".repeat(32), GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: "test@example.invalid",
    GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY: "fixture",
  };
  expect(() => assertGooglePlayStagingTester("test-user", env)).not.toThrow();
  for (const key of Object.keys(env)) {
    expect(() => assertGooglePlayStagingTester("test-user", { ...env, [key]: "" })).toThrow();
  }
  expect(() => assertGooglePlayStagingTester("other-user", env)).toThrow();
});
