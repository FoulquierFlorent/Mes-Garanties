import { STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";
import { describe, expect, it, vi } from "vitest";
import {
  isAppleNotificationToken,
  readAppleSubscription,
  readOriginalApplePurchase,
  refreshAppleSubscriptionFromNotification,
} from "../lib/apple-subscriptions.server";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: lookup } }));

const userId = "9e9873fb-db1b-4fb4-8d80-bd6c064e3a2e";
const originalTransactionId = "2000000000001";

function appleResponse(overrides: Record<string, unknown> = {}, status = 1) {
  const transaction = {
    bundleId: "com.mesgaranties.app",
    environment: "Sandbox",
    originalTransactionId,
    transactionId: "2000000000002",
    productId: "com.mesgaranties.app.famille.yearly",
    appAccountToken: userId,
    inAppOwnershipType: "PURCHASED",
    expiresDate: 2000,
    signedDate: 900,
    ...overrides,
  };
  const payload = btoa(JSON.stringify(transaction));
  return {
    bundleId: "com.mesgaranties.app",
    environment: "Sandbox",
    data: [
      {
        lastTransactions: [
          {
            originalTransactionId,
            status,
            signedTransactionInfo: `header.${payload}.signature`,
          },
        ],
      },
    ],
  };
}

function check(response: unknown) {
  return readAppleSubscription(response, "Sandbox", originalTransactionId, userId, 1000);
}

describe("Apple subscription verification", () => {
  it("maps an active App Store product to the corresponding existing plan", () => {
    expect(check(appleResponse())).toMatchObject({ plan: "famille", active: true });
  });

  it.each([
    ["solo", "monthly"],
    ["solo", "yearly"],
    ["famille", "monthly"],
    ["famille", "yearly"],
    ["titane", "monthly"],
    ["titane", "yearly"],
  ])("recognizes the Apple product for %s / %s", (plan, period) => {
    expect(
      check(appleResponse({ productId: `com.mesgaranties.app.${plan}.${period}` })),
    ).toMatchObject({ plan, active: true });
  });

  it("uses the current plan and expiry on renewal or a completed plan change", () => {
    const renewed = appleResponse({
      productId: "com.mesgaranties.app.titane.monthly",
      expiresDate: 3000,
      originalPurchaseDate: 700,
      purchaseDate: 900,
      signedDate: 950,
    });
    expect(check(renewed)).toMatchObject({
      plan: "titane",
      active: true,
      expiresAt: 3000,
      purchasedAt: 700,
      currentPurchaseAt: 900,
    });
    expect(
      readAppleSubscription(renewed, "Sandbox", originalTransactionId, userId, 3000),
    ).toMatchObject({ plan: "titane", active: false });
  });

  it("keeps a cancelled renewal active until Apple reports expiry", () => {
    const response = appleResponse();
    // Auto-renewal intent is independent from the current transaction's access.
    Object.assign(response.data[0]!.lastTransactions[0]!, {
      signedRenewalInfo: `header.${btoa(JSON.stringify({ autoRenewStatus: 0 }))}.signature`,
    });
    expect(check(response)?.active).toBe(true);
    expect(check(appleResponse({ expiresDate: 1000 }, 2))).toMatchObject({
      active: false,
      status: 2,
    });
  });

  it("distinguishes the original purchase from a current transaction and its signature", () => {
    expect(
      check(appleResponse({ originalPurchaseDate: 700, purchaseDate: 800, signedDate: 900 })),
    ).toMatchObject({ purchasedAt: 700, currentPurchaseAt: 800, signedAt: 900 });
    expect(check(appleResponse())?.purchasedAt).toBeUndefined();
  });

  it("uses the current timestamp only for a verified purchase, never a renewal", () => {
    const dates = { purchaseDate: 900, originalPurchaseDate: 700 };
    expect(
      check(appleResponse({ ...dates, transactionReason: "PURCHASE" }))?.checkoutPurchaseAt,
    ).toBe(900);
    expect(
      check(appleResponse({ ...dates, transactionReason: "RENEWAL" }))?.checkoutPurchaseAt,
    ).toBeUndefined();
    expect(check(appleResponse(dates))?.checkoutPurchaseAt).toBeUndefined();
    expect(
      check(appleResponse({ ...dates, transactionId: originalTransactionId }))?.checkoutPurchaseAt,
    ).toBe(900);
  });

  it("only uses the original Apple purchase to reconcile the same account and product", () => {
    const expected = {
      environment: "Sandbox" as const,
      originalTransactionId,
      productId: "com.mesgaranties.app.famille.yearly",
    };
    const initial = {
      originalPurchaseDate: 700,
      purchaseDate: 750,
      transactionId: originalTransactionId,
    };
    const proof = (overrides: Record<string, unknown> = {}) =>
      appleResponse({ ...initial, ...overrides }).data[0]!.lastTransactions[0]!;
    expect(readOriginalApplePurchase(proof(), expected, userId)).toBe(750);
    expect(
      readOriginalApplePurchase(proof({ transactionReason: "RENEWAL" }), expected, userId),
    ).toBeUndefined();
    expect(
      readOriginalApplePurchase(
        proof({ productId: "com.mesgaranties.app.solo.monthly" }),
        expected,
        userId,
      ),
    ).toBeUndefined();
    expect(
      readOriginalApplePurchase(proof({ transactionId: "2000000000002" }), expected, userId),
    ).toBeUndefined();
    expect(
      readOriginalApplePurchase(proof({ appAccountToken: undefined }), expected, userId),
    ).toBeUndefined();
  });

  it("declines another account, unknown products and mismatched transaction IDs", () => {
    expect(
      check(appleResponse({ appAccountToken: "3d56c9e1-b081-4f4b-925c-43aa93503f48" })),
    ).toBeNull();
    expect(check(appleResponse({ productId: "com.mesgaranties.app.unknown" }))).toBeNull();
    expect(check(appleResponse({ originalTransactionId: "123" }))).toBeNull();
    expect(check(appleResponse({ appAccountToken: undefined }))).toBeNull();
  });

  it("does not activate expired, revoked, upgraded or inactive subscriptions", () => {
    for (const response of [
      appleResponse({ expiresDate: 1000 }),
      appleResponse({ revocationDate: 999 }),
      appleResponse({ isUpgraded: true }),
      appleResponse({}, 2),
    ]) {
      expect(check(response)?.active).toBe(false);
    }
  });

  it("rejects a sandbox response in production", () => {
    expect(() =>
      readAppleSubscription(appleResponse(), "Production", originalTransactionId, userId),
    ).toThrow("apple_store_environment_mismatch");
  });
});

it("requires the scoped notification token before contacting Apple", async () => {
  const token = "a".repeat(43);
  vi.stubEnv("APPLE_STORE_NOTIFICATION_TOKEN", token);
  try {
    await expect(isAppleNotificationToken(token)).resolves.toBe(true);
    await expect(isAppleNotificationToken("b".repeat(43))).resolves.toBe(false);
    await expect(isAppleNotificationToken(null)).resolves.toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("looks up a Sandbox notification only on the explicitly isolated database", async () => {
  const hint = `header.${btoa(JSON.stringify({ originalTransactionId }))}.signature`;
  const notification = `header.${btoa(
    JSON.stringify({
      data: { environment: "Sandbox", signedTransactionInfo: hint },
    }),
  )}.signature`;
  lookup.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
  });
  vi.stubEnv("APPLE_STORE_ENVIRONMENT", "Sandbox");
  vi.stubEnv("APPLE_STORE_SANDBOX_ENABLED", "true");
  vi.stubEnv("STORE_REVIEW_SUPABASE_URL", STAGING_SUPABASE_URL);
  vi.stubEnv("SUPABASE_URL", "https://production.supabase.co");
  try {
    await refreshAppleSubscriptionFromNotification(notification);
    expect(lookup).not.toHaveBeenCalled();
    vi.stubEnv("SUPABASE_URL", STAGING_SUPABASE_URL);
    vi.stubEnv("APPLE_STORE_SANDBOX_ENABLED", "false");
    await refreshAppleSubscriptionFromNotification(notification);
    expect(lookup).not.toHaveBeenCalled();
    vi.stubEnv("APPLE_STORE_SANDBOX_ENABLED", "true");
    await refreshAppleSubscriptionFromNotification(notification);
    expect(lookup).toHaveBeenCalledExactlyOnceWith("apple_household_entitlements");
  } finally {
    vi.unstubAllEnvs();
  }
});
