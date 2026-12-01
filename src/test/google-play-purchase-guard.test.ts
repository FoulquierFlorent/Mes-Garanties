import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  cancel: vi.fn(),
  purchase: vi.fn(),
  getPurchases: vi.fn(),
  check: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {},
  registerPlugin: () => ({ purchase: mocks.purchase, getPurchases: mocks.getPurchases }),
}));
vi.mock("../lib/google-play-subscriptions.functions", () => ({
  startGooglePlayPurchase: mocks.start,
  checkGooglePlayPurchase: mocks.check,
}));
vi.mock("../lib/purchase-context", () => ({
  purchaseContext: async () => ({ session: { access_token: "test" }, householdId: "test-household" }),
}));

vi.mock("../lib/store-checkout.functions", () => ({ cancelStoreCheckout: mocks.cancel }));

import { buyGooglePlayProduct } from "../lib/google-play-purchases";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getPurchases.mockResolvedValue({ purchaseTokens: [] });
});

it("does not start Google Play Billing when the household already has a subscription", async () => {
  mocks.start.mockResolvedValue({ status: "already_subscribed" });

  await expect(buyGooglePlayProduct("famille.yearly")).resolves.toBe("already_subscribed");
  expect(mocks.purchase).not.toHaveBeenCalled();
  expect(mocks.check).not.toHaveBeenCalled();
});

it("handles an existing purchase found by Google Play without recording a new purchase", async () => {
  mocks.start.mockResolvedValue({ status: "ready", accountReference: "account" });
  mocks.purchase.mockResolvedValue({ status: "already_subscribed" });

  await expect(buyGooglePlayProduct("solo.monthly")).resolves.toBe("already_subscribed");
  expect(mocks.purchase).toHaveBeenCalledExactlyOnceWith({
    productId: "solo", basePlanId: "monthly", accountReference: "account",
  });
  expect(mocks.check).not.toHaveBeenCalled();
});

it("still verifies a new purchase after Google Play confirms it", async () => {
  mocks.start.mockResolvedValue({ status: "ready", accountReference: "account" });
  mocks.purchase.mockResolvedValue({ status: "purchased", purchaseToken: "test-purchase" });
  mocks.check.mockResolvedValue("active");

  await expect(buyGooglePlayProduct("titane.yearly")).resolves.toBe("active");
  expect(mocks.check).toHaveBeenCalledExactlyOnceWith({
    data: { householdId: "test-household", purchaseToken: "test-purchase", oldPurchaseToken: undefined },
    headers: { Authorization: "Bearer test" },
  });
});

it("replaces a verified old purchase instead of creating a second subscription", async () => {
  mocks.getPurchases.mockResolvedValue({ purchaseTokens: ["old-token"] });
  mocks.start.mockResolvedValue({ status: "ready", accountReference: "account", oldProductId: "solo" });
  mocks.purchase.mockResolvedValue({ status: "purchased", purchaseToken: "new-token" });
  mocks.check.mockResolvedValue("active");

  await expect(buyGooglePlayProduct("famille.yearly")).resolves.toBe("active");
  expect(mocks.start).toHaveBeenCalledExactlyOnceWith({
    data: { householdId: "test-household", productId: "famille", basePlanId: "yearly", oldPurchaseToken: "old-token" },
    headers: { Authorization: "Bearer test" },
  });
  expect(mocks.purchase).toHaveBeenCalledExactlyOnceWith({
    productId: "famille", basePlanId: "yearly", accountReference: "account",
    replacement: { purchaseToken: "old-token", productId: "solo" },
  });
  expect(mocks.check).toHaveBeenCalledExactlyOnceWith({
    data: { householdId: "test-household", purchaseToken: "new-token", oldPurchaseToken: "old-token" },
    headers: { Authorization: "Bearer test" },
  });
});

it.each([
  { tokens: ["old-token"], response: { status: "ready", accountReference: "account" }, expected: "already_subscribed" },
  { tokens: [], response: { status: "ready", accountReference: "account", oldProductId: "solo" }, expected: "already_subscribed" },
  { tokens: ["old-token"], response: { status: "unchanged" }, expected: "unchanged" },
  { tokens: ["a", "b"], response: null, expected: "already_subscribed" },
])("avoids checkout when the current subscription cannot be safely replaced", async ({ tokens, response, expected }) => {
  mocks.getPurchases.mockResolvedValue({ purchaseTokens: tokens });
  mocks.start.mockResolvedValue(response);

  await expect(buyGooglePlayProduct("solo.monthly")).resolves.toBe(expected);
  expect(mocks.purchase).not.toHaveBeenCalled();
  expect(mocks.check).not.toHaveBeenCalled();
});

it("does not start Google checkout while another checkout is reserved", async () => {
  mocks.start.mockResolvedValue({ status: "checkout_blocked" });
  await expect(buyGooglePlayProduct("solo.monthly")).resolves.toBe("checkout_blocked");
  expect(mocks.purchase).not.toHaveBeenCalled();
});

it.each(["pending", "cancelled"] as const)("handles %s without verifying a purchase", async (status) => {
  mocks.start.mockResolvedValue({ status: "ready", accountReference: "account", reservationId: "reservation" });
  mocks.purchase.mockResolvedValue({ status });
  await expect(buyGooglePlayProduct("solo.monthly")).resolves.toBe(status);
  expect(mocks.check).not.toHaveBeenCalled();
  if (status === "pending") expect(mocks.cancel).not.toHaveBeenCalled();
  else expect(mocks.cancel).toHaveBeenCalledExactlyOnceWith({
    data: { householdId: "test-household", store: "google", reservationId: "reservation" },
    headers: { Authorization: "Bearer test" },
  });
});
