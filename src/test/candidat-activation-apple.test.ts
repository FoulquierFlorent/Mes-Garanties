import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertAppleStoreAccess,
  checkAppleStoreConfiguration,
} from "@/lib/apple-subscriptions.server";
import { STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";

const userId = "00000000-0000-4000-8000-000000000001";
afterEach(() => vi.unstubAllEnvs());

describe("Ouverture des nouveaux achats Apple", () => {
  it.each([undefined, "false"])(
    "bloque une nouvelle réservation avant la signature en production (%s)",
    async (value) => {
      vi.stubEnv("APPLE_STORE_ENVIRONMENT", "Production");
      vi.stubEnv("APPLE_STORE_PURCHASES_ENABLED", value);
      expect(assertAppleStoreAccess(userId)).toBe("Production");
      await expect(checkAppleStoreConfiguration(userId)).rejects.toThrow(
        "apple_store_checkout_disabled",
      );
    },
  );
  it("permet la signature après ouverture et dans le Sandbox déjà habilité", async () => {
    const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const pem = Buffer.from(await crypto.subtle.exportKey("pkcs8", keys.privateKey)).toString(
      "base64",
    );
    vi.stubEnv("APPLE_STORE_ISSUER_ID", "fixture");
    vi.stubEnv("APPLE_STORE_KEY_ID", "fixture");
    vi.stubEnv("APPLE_STORE_PRIVATE_KEY", pem);
    vi.stubEnv("APPLE_STORE_ENVIRONMENT", "Production");
    vi.stubEnv("APPLE_STORE_PURCHASES_ENABLED", "true");
    await expect(checkAppleStoreConfiguration(userId)).resolves.toBeUndefined();
    vi.stubEnv("APPLE_STORE_PURCHASES_ENABLED", "false");
    vi.stubEnv("APPLE_STORE_ENVIRONMENT", "Sandbox");
    vi.stubEnv("APPLE_STORE_SANDBOX_ENABLED", "true");
    vi.stubEnv("SUPABASE_URL", STAGING_SUPABASE_URL);
    vi.stubEnv("STORE_REVIEW_SUPABASE_URL", STAGING_SUPABASE_URL);
    vi.stubEnv("STORE_REVIEW_USER_IDS", userId);
    vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "false");
    await expect(checkAppleStoreConfiguration(userId)).rejects.toThrow(
      "apple_store_checkout_disabled",
    );
    vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "true");
    await expect(checkAppleStoreConfiguration(userId)).resolves.toBeUndefined();
  });
});
