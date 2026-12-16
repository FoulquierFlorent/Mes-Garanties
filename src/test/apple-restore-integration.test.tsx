import { fireEvent, cleanup, screen, render } from "@testing-library/react";
import { afterEach, beforeEach, beforeAll, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import { Route } from "@/routes/tarifs";
import { PARIS } from "@/lib/paris-auth";
import { STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";
import { startApplePurchase } from "@/lib/apple-subscriptions.functions";

// Run the actual pricing page, purchase logic and server handlers. The native bridge,
// authenticated transport, Apple responses and database calls use isolated fixtures.
const f = vi.hoisted(() => ({
  user: "00000000-0000-4000-8000-000000000001",
  home: "00000000-0000-4000-8000-000000000002",
  rpc: vi.fn(),
  fetch: vi.fn(),
  member: vi.fn(),
  match: vi.fn(),
  restorePurchases: vi.fn(),
  purchase: vi.fn(),
  finishTransactions: vi.fn(),
  getProducts: vi.fn(),
  getTransactions: vi.fn(),
  invalidateQueries: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => "ios",
    isPluginAvailable: (name: string) => name === "MesGarantiesStoreKit",
  },
  registerPlugin: () => f,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => f }));
vi.mock("@/lib/google-play-purchases", () => ({ hasGooglePlayPurchases: () => false }));
vi.mock("@/components/RightBanner", () => ({ RightBanner: () => null }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: f.rpc } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: f.user }, access_token: "fixture" } },
      }),
    },
    from: (table: string) => {
      expect(table).toBe("household_members");
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        limit: f.member,
      };
    },
    rpc: (name: string) => {
      expect(name).toBe("get_store_checkout_state");
      return Promise.resolve({ data: null, error: null });
    },
  },
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      inputValidator: (schema: { parse: (x: unknown) => unknown }) => ({
        handler:
          (fn: (args: unknown) => unknown) =>
          async ({ data, headers }: { data: unknown; headers: Record<string, string> }) => {
            expect(headers["Authorization"]).toBe("Bearer fixture");
            const supabase = {
              rpc: f.rpc,
              from: (name: string) => {
                expect(name).toBe("households");
                return {
                  select() {
                    return this;
                  },
                  eq(k: string, v: string) {
                    expect(v).toBe(k === "id" ? f.home : f.user);
                    return this;
                  },
                  maybeSingle: f.match,
                };
              },
            };
            return fn({ data: schema.parse(data), context: { userId: f.user, supabase } });
          },
      }),
    }),
  }),
}));
const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
const orig = "9990101";
const bundleId = "com.mesgaranties.app";
let privateKey: string;
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString(
    "base64",
  );
});
beforeEach(() => {
  vi.resetAllMocks();
  for (const [k, v] of Object.entries({
    VITE_ENABLE_APPLE_PURCHASES: "false",
    VITE_ENABLE_APPLE_RESTORE: "true",
    SUPABASE_URL: PARIS,
    APPLE_STORE_PURCHASES_ENABLED: "false",
    APPLE_STORE_ENVIRONMENT: "Production",
    APPLE_STORE_ISSUER_ID: "fixture",
    APPLE_STORE_KEY_ID: "fixture",
    APPLE_STORE_PRIVATE_KEY: privateKey,
  }))
    vi.stubEnv(k, v);
  f.member.mockResolvedValue({ data: [{ household_id: f.home }] });
  f.match.mockResolvedValue({ data: { id: f.home } });
  f.restorePurchases.mockResolvedValue({ originalTransactionIds: [orig, orig] });
  f.rpc.mockResolvedValue({ data: "solo", error: null });
  vi.stubGlobal("fetch", f.fetch);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function receipt(
  product: string,
  options: { owner?: string; environment?: string; expired?: boolean } = {},
) {
  const environment = options.environment ?? "Production";
  const payload = {
    bundleId,
    environment,
    originalTransactionId: orig,
    transactionId: orig,
    productId: bundleId + "." + product,
    appAccountToken: options.owner ?? f.user,
    inAppOwnershipType: "PURCHASED",
    expiresDate: Date.now() + (options.expired ? -60000 : 60000),
    signedDate: Date.now(),
    purchaseDate: Date.now() - 120000,
    transactionReason: "PURCHASE",
  };
  const signedTransactionInfo =
    "e30." + Buffer.from(JSON.stringify(payload)).toString("base64url") + ".stub";
  f.fetch.mockResolvedValue(
    Response.json({
      bundleId,
      environment,
      data: [
        {
          lastTransactions: [
            { originalTransactionId: orig, status: options.expired ? 2 : 1, signedTransactionInfo },
          ],
        },
      ],
    }),
  );
}
const active = "Votre abonnement est actif.";
const empty = "Aucun abonnement actif n’a été retrouvé pour ce compte.";
const fail = /Restauration impossible/;
async function restore(expected: string | RegExp) {
  render(<Page />);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.restorePurchases).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Restaurer mes achats" }));
  await screen.findByText(expected);
  expect(f.purchase).not.toHaveBeenCalled();
  expect(f.getTransactions).not.toHaveBeenCalled();
  expect(f.getProducts).not.toHaveBeenCalled();
  expect(f.rpc.mock.calls.some((args) => args[0] === "reserve_store_checkout")).toBe(false);
}
for (const tier of ["solo", "famille", "titane"])
  for (const term of ["monthly", "yearly"]) {
    const product = tier + "." + term;
    it("restaure " + product + " avec réservations fermées", async () => {
      receipt(product);
      f.rpc.mockResolvedValue({ data: tier, error: null });
      await restore(active);
      expect(f.fetch).toHaveBeenCalledExactlyOnceWith(
        "https://api.storekit.apple.com/inApps/v1/subscriptions/" + orig,
        expect.objectContaining({ redirect: "manual" }),
      );
      expect(f.rpc).toHaveBeenCalledTimes(2);
      expect(f.rpc).toHaveBeenNthCalledWith(
        1,
        "record_apple_household_entitlement",
        expect.objectContaining({
          _active: true,
          _plan: tier,
          _household_id: f.home,
          _purchaser_id: f.user,
        }),
      );
      expect(f.rpc).toHaveBeenNthCalledWith(
        2,
        "resolve_verified_store_checkout",
        expect.objectContaining({ _product: product, _transaction_key: orig }),
      );
      expect(f.finishTransactions).toHaveBeenCalledExactlyOnceWith({ originalTransactionId: orig });
      expect(f.invalidateQueries).toHaveBeenCalledTimes(1);
    });
  }
it("refuse directement une nouvelle réservation serveur", async () => {
  await expect(
    startApplePurchase({
      data: { householdId: f.home, productId: bundleId + ".solo.monthly" },
      headers: { Authorization: "Bearer fixture" },
    }),
  ).rejects.toThrow("apple_store_checkout_disabled");
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.rpc).not.toHaveBeenCalled();
});
it("clôture une transaction expirée sans rétablir les droits", async () => {
  receipt("solo.monthly", { expired: true });
  f.rpc.mockResolvedValue({ data: "gratuit", error: null });
  await restore(empty);
  expect(f.rpc).toHaveBeenCalledWith(
    "record_apple_household_entitlement",
    expect.objectContaining({ _active: false }),
  );
  expect(f.finishTransactions).toHaveBeenCalledTimes(1);
});
it("interrompt si le foyer ne correspond pas", async () => {
  f.match.mockResolvedValue({ data: null });
  await restore(fail);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.rpc).not.toHaveBeenCalled();
});
it("ignore le reçu d’un autre client", async () => {
  receipt("famille.yearly", { owner: f.home });
  await restore(empty);
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.finishTransactions).not.toHaveBeenCalled();
});
it.each([301, 302, 303, 307, 308])("refuse la redirection Apple %i sans modifier le foyer", async (status) => {
  f.fetch.mockResolvedValue(new Response(null, {
    status,
    headers: { Location: "https://example.invalid/blocked" },
  }));
  await restore(fail);
  expect(f.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.storekit.apple.com/inApps/v1/subscriptions/" + orig,
    expect.objectContaining({ redirect: "manual" }),
  );
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.finishTransactions).not.toHaveBeenCalled();
});
it("ne clôture pas après une panne Apple", async () => {
  f.fetch.mockResolvedValue(new Response(null, { status: 503 }));
  await restore(fail);
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.finishTransactions).not.toHaveBeenCalled();
});
it("ne clôture pas si la sauvegarde échoue", async () => {
  receipt("solo.yearly");
  f.rpc.mockResolvedValue({ error: { code: "fixture" } });
  await restore(fail);
  expect(f.rpc).toHaveBeenCalledTimes(1);
  expect(f.finishTransactions).not.toHaveBeenCalled();
});
it("ne conserve pas de reçu Sandbox à Paris", async () => {
  receipt("solo.yearly", { environment: "Sandbox" });
  await restore(fail);
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.finishTransactions).not.toHaveBeenCalled();
});
it("restaure dans le Sandbox isolé d’un testeur autorisé", async () => {
  for (const [k, v] of Object.entries({
    SUPABASE_URL: STAGING_SUPABASE_URL,
    STORE_REVIEW_SUPABASE_URL: STAGING_SUPABASE_URL,
    APPLE_STORE_ENVIRONMENT: "Sandbox",
    APPLE_STORE_SANDBOX_ENABLED: "true",
    STORE_REVIEW_USER_IDS: f.user,
  }))
    vi.stubEnv(k, v);
  await expect(
    startApplePurchase({
      data: { householdId: f.home, productId: bundleId + ".solo.yearly" },
      headers: { Authorization: "Bearer fixture" },
    }),
  ).rejects.toThrow("apple_store_checkout_disabled");
  expect(f.rpc).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
  receipt("solo.yearly", { environment: "Sandbox" });
  await restore(active);
  expect(f.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://api.storekit-sandbox.apple.com/inApps/v1/subscriptions/" + orig,
    expect.objectContaining({ redirect: "error" }),
  );
  expect(f.finishTransactions).toHaveBeenCalledTimes(1);
});
