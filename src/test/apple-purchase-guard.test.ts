import { beforeEach, describe, expect, it, vi } from "vitest";

const methods = vi.hoisted(() => ({
  start: vi.fn(),
  validate: vi.fn(),
  purchase: vi.fn(),
  restorePurchases: vi.fn(),
  finishTransactions: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {},
  registerPlugin: () => methods,
}));
vi.mock("@/lib/purchase-context", () => ({
  purchaseContext: async () => ({ session: { access_token: "fixture", user: { id: "owner" } }, householdId: "household" }),
}));
vi.mock("@/lib/apple-subscriptions.functions", () => ({
  startApplePurchase: methods.start,
  checkAppleSubscription: methods.validate,
}));

import { buyAppleProduct, syncApplePurchases } from "@/lib/apple-purchases";

describe("contrôle avant achat Apple", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    methods.validate.mockResolvedValue({ active: true, persisted: true });
  });

  it("n’ouvre pas StoreKit si un abonnement incompatible est actif", async () => {
    methods.start.mockResolvedValue("already_subscribed");
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("already_subscribed");
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("n’ouvre pas StoreKit si le contrôle serveur est indisponible", async () => {
    methods.start.mockRejectedValue(new Error("server unavailable"));
    await expect(buyAppleProduct("com.mesgaranties.app.solo.monthly")).rejects.toThrow("server unavailable");
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("ouvre StoreKit et vérifie la transaction après autorisation", async () => {
    methods.start.mockResolvedValue("ready");
    methods.purchase.mockResolvedValue({ status: "verified", originalTransactionId: "123" });
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("active");
    expect(methods.start).toHaveBeenCalledExactlyOnceWith({
      data: { householdId: "household" },
      headers: { Authorization: "Bearer fixture" },
    });
    expect(methods.finishTransactions).toHaveBeenCalledExactlyOnceWith({ originalTransactionId: "123" });
  });

  it("permet la restauration indépendamment de l’autorisation d’acheter", async () => {
    methods.restorePurchases.mockResolvedValue({ originalTransactionIds: ["123"] });
    expect(await syncApplePurchases(true)).toBe("active");
    expect(methods.start).not.toHaveBeenCalled();
  });
});
