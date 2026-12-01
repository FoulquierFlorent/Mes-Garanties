import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  purchase: vi.fn(),
  check: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {},
  registerPlugin: () => ({ purchase: mocks.purchase }),
}));
vi.mock("../lib/google-play-subscriptions.functions", () => ({
  startGooglePlayPurchase: mocks.start,
  checkGooglePlayPurchase: mocks.check,
}));
vi.mock("../lib/purchase-context", () => ({
  purchaseContext: async () => ({ session: { access_token: "test" }, householdId: "test-household" }),
}));

import { buyGooglePlayProduct } from "../lib/google-play-purchases";

beforeEach(() => vi.resetAllMocks());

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
    data: { householdId: "test-household", purchaseToken: "test-purchase" },
    headers: { Authorization: "Bearer test" },
  });
});
