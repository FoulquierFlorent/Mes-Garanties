import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const methods = vi.hoisted(() => ({
  start: vi.fn(),
  cancel: vi.fn(),
  validate: vi.fn(),
  purchase: vi.fn(),
  restorePurchases: vi.fn(),
  getTransactions: vi.fn(),
  finishTransactions: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => "ios",
    isPluginAvailable: (name: string) => name === "MesGarantiesStoreKit",
  },
  registerPlugin: () => methods,
}));
vi.mock("@/lib/purchase-context", () => ({
  purchaseContext: async () => ({
    session: { access_token: "fixture", user: { id: "owner" } },
    householdId: "household",
  }),
}));
vi.mock("@/lib/apple-subscriptions.functions", () => ({
  startApplePurchase: methods.start,
  checkAppleSubscription: methods.validate,
}));

vi.mock("@/lib/store-checkout.functions", () => ({ cancelStoreCheckout: methods.cancel }));

import { buyAppleProduct, syncApplePurchases } from "@/lib/apple-purchases";

describe("contrôle avant achat Apple", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "true");
    methods.getTransactions.mockResolvedValue({ originalTransactionIds: [] });
    methods.validate.mockResolvedValue({ active: true, persisted: true });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("libère immédiatement la réservation avant paiement si le produit manque", async () => {
    methods.start.mockResolvedValue({ status: "ready", reservationId: "unique" });
    methods.purchase.mockRejectedValue(new Error("storekit_product_unavailable"));
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("not_started");
    expect(methods.cancel).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        data: { householdId: "household", store: "apple", reservationId: "unique" },
      }),
    );
  });
  it("garde le verrou si la boutique peut avoir encaissé", async () => {
    methods.start.mockResolvedValue({ status: "ready", reservationId: "unique" });
    methods.purchase.mockRejectedValue(new Error("storekit_purchase_failed"));
    await expect(buyAppleProduct("com.mesgaranties.app.solo.monthly")).rejects.toThrow();
    expect(methods.cancel).not.toHaveBeenCalled();
  });
  it("identifie la formule active au lieu de confirmer un changement fictif", async () => {
    methods.getTransactions.mockResolvedValue({ originalTransactionIds: ["123"] });
    methods.validate.mockResolvedValue({
      active: true,
      persisted: true,
      productId: "com.mesgaranties.app.solo.monthly",
    });
    expect(await buyAppleProduct("com.mesgaranties.app.famille.yearly")).toEqual({
      status: "different_offer",
      productId: "com.mesgaranties.app.solo.monthly",
    });
    expect(methods.start).not.toHaveBeenCalled();
  });
  it("interdit un achat direct lorsque seule la restauration est ouverte", async () => {
    vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "false");
    vi.stubEnv("VITE_ENABLE_APPLE_RESTORE", "true");
    await expect(buyAppleProduct("com.mesgaranties.app.solo.monthly")).rejects.toThrow(
      "apple_store_checkout_disabled",
    );
    expect(methods.getTransactions).not.toHaveBeenCalled();
    expect(methods.start).not.toHaveBeenCalled();
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("n’ouvre pas StoreKit si un abonnement incompatible est actif", async () => {
    methods.start.mockResolvedValue({ status: "checkout_blocked" });
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("checkout_blocked");
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("n’ouvre pas StoreKit si le contrôle serveur est indisponible", async () => {
    methods.start.mockRejectedValue(new Error("server unavailable"));
    await expect(buyAppleProduct("com.mesgaranties.app.solo.monthly")).rejects.toThrow(
      "server unavailable",
    );
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("restaure un abonnement Apple déjà actif avant de réserver un nouvel achat", async () => {
    methods.getTransactions.mockResolvedValue({ originalTransactionIds: ["123"] });
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("active");
    expect(methods.start).not.toHaveBeenCalled();
    expect(methods.purchase).not.toHaveBeenCalled();
    expect(methods.validate).toHaveBeenCalledExactlyOnceWith({
      data: { householdId: "household", originalTransactionId: "123" },
      headers: { Authorization: "Bearer fixture" },
    });
  });

  it("ne réserve rien si une transaction Apple existante n'a pas pu être vérifiée", async () => {
    methods.getTransactions.mockResolvedValue({ originalTransactionIds: ["123"] });
    methods.validate.mockRejectedValue(new Error("Apple temporarily unavailable"));
    await expect(buyAppleProduct("com.mesgaranties.app.solo.monthly")).rejects.toThrow(
      "apple_sync_incomplete",
    );
    expect(methods.start).not.toHaveBeenCalled();
    expect(methods.purchase).not.toHaveBeenCalled();
  });

  it("ouvre StoreKit et vérifie la transaction après autorisation", async () => {
    methods.start.mockResolvedValue({ status: "ready", reservationId: "reservation" });
    methods.purchase.mockResolvedValue({ status: "verified", originalTransactionId: "123" });
    expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe("active");
    expect(methods.start).toHaveBeenCalledExactlyOnceWith({
      data: { householdId: "household", productId: "com.mesgaranties.app.solo.monthly" },
      headers: { Authorization: "Bearer fixture" },
    });
    expect(methods.validate).toHaveBeenCalledExactlyOnceWith({
      data: {
        householdId: "household",
        originalTransactionId: "123",
        reservationId: "reservation",
      },
      headers: { Authorization: "Bearer fixture" },
    });
    expect(methods.finishTransactions).toHaveBeenCalledExactlyOnceWith({
      originalTransactionId: "123",
    });
  });

  it.each(["pending", "cancelled"] as const)(
    "gère le statut %s sans confirmer de transaction",
    async (status) => {
      methods.start.mockResolvedValue({ status: "ready", reservationId: "reservation" });
      methods.purchase.mockResolvedValue({ status });
      expect(await buyAppleProduct("com.mesgaranties.app.solo.monthly")).toBe(status);
      expect(methods.validate).not.toHaveBeenCalled();
      if (status === "pending") expect(methods.cancel).not.toHaveBeenCalled();
      else
        expect(methods.cancel).toHaveBeenCalledExactlyOnceWith({
          data: { householdId: "household", store: "apple", reservationId: "reservation" },
          headers: { Authorization: "Bearer fixture" },
        });
    },
  );

  it("permet la restauration indépendamment de l’autorisation d’acheter", async () => {
    vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "false");
    vi.stubEnv("VITE_ENABLE_APPLE_RESTORE", "true");
    methods.restorePurchases.mockResolvedValue({ originalTransactionIds: ["123"] });
    expect(await syncApplePurchases(true)).toBe("active");
    expect(methods.start).not.toHaveBeenCalled();
  });
  it("keeps restoration idempotent and finalizes an expired receipt without granting access", async () => {
    methods.restorePurchases.mockResolvedValue({ originalTransactionIds: ["123", "123"] });
    methods.validate.mockResolvedValue({ active: false, persisted: true });
    expect(await syncApplePurchases(true)).toBe("unconfirmed");
    expect(methods.start).not.toHaveBeenCalled();
    expect(methods.purchase).not.toHaveBeenCalled();
    expect(methods.validate).toHaveBeenCalledTimes(1);
    expect(methods.finishTransactions).toHaveBeenCalledExactlyOnceWith({
      originalTransactionId: "123",
    });
  });
});
