import { Miniflare, convertV4MiniflareOptions, Response } from "miniflare";
import { resolve } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { randomBytes, generateKeyPairSync } from "node:crypto";
const root = resolve(process.argv[2] || ".output/server");
const cfg = JSON.parse(readFileSync(root + "/wrangler.json", "utf8"));
const paris = "https://cohfcprkwiszcenxzalg.supabase.co";
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const token = randomBytes(32).toString("base64url");
const purchaser = "00000000-0000-4000-8000-000000000022";
const home = "00000000-0000-4000-8000-000000000023";
const bundleId = "com.mesgaranties.app";
const originalTransactionId = "90000000001";
const jws = (data) =>
  "fixture." + Buffer.from(JSON.stringify(data)).toString("base64url") + ".fixture";
const json = (data) =>
  new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
let product,
  failApple = false,
  badUser = false;
const writes = [],
  closed = [],
  calls = [];
const mock = async (req) => {
  const u = new URL(req.url);
  calls.push(u.pathname);
  if (u.origin === paris) {
    if (
      u.pathname === "/rest/v1/apple_household_entitlements" &&
      u.searchParams.get("original_transaction_id") === "eq." + originalTransactionId
    )
      return json([{ household_id: home, purchaser_id: purchaser }]);
    if (u.pathname === "/rest/v1/rpc/record_apple_household_entitlement") {
      writes.push(await req.json());
      return json(product.split(".")[0]);
    }
    if (u.pathname === "/rest/v1/rpc/resolve_verified_store_checkout") {
      closed.push(await req.json());
      return new Response(null, { status: 204 });
    }
  }
  if (
    u.origin === "https://api.storekit.apple.com" &&
    u.pathname === "/inApps/v1/subscriptions/" + originalTransactionId
  ) {
    if (failApple) return new Response(null, { status: 503 });
    const t = {
      bundleId,
      environment: "Production",
      originalTransactionId,
      transactionId: originalTransactionId,
      productId: bundleId + "." + product,
      appAccountToken: badUser ? home : purchaser,
      inAppOwnershipType: "PURCHASED",
      expiresDate: Date.now() + 600000,
      signedDate: Date.now(),
      purchaseDate: Date.now() - 4000,
      transactionReason: "PURCHASE",
    };
    return json({
      bundleId,
      environment: "Production",
      data: [
        { lastTransactions: [{ originalTransactionId, status: 1, signedTransactionInfo: jws(t) }] },
      ],
    });
  }
  return new Response("No network", { status: 503 });
};
const mf = new Miniflare(
  convertV4MiniflareOptions({
    cf: false,
    host: "127.0.0.1",
    port: 0,
    modulesRoot: root,
    modules: readdirSync(root, { recursive: true })
      .filter((x) => x.endsWith(".mjs"))
      .sort((a, b) => (a === cfg.main ? -1 : b === cfg.main ? 1 : 0))
      .map((path) => ({ type: "ESModule", path: resolve(root, path) })),
    compatibilityDate: cfg.compatibility_date,
    compatibilityFlags: [...cfg.compatibility_flags, "fetch_redirect_error"],
    bindings: {
      SUPABASE_URL: paris,
      APPLE_STORE_ENVIRONMENT: "Production",
      APPLE_STORE_ISSUER_ID: "fixture",
      APPLE_STORE_KEY_ID: "fixture",
      APPLE_STORE_PRIVATE_KEY: privateKey.export({ format: "pem", type: "pkcs8" }),
      APPLE_STORE_NOTIFICATION_TOKEN: token,
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_fictif",
      MG_PARIS_AUTH: "true",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fictif",
      GOOGLE_PLAY_PURCHASES_ENABLED: "false",
      APPLE_STORE_PURCHASES_ENABLED: "false",
    },
    outboundService: mock,
  }),
);
try {
  for (const origin of ["https://mesgaranties.com", "https://www.mesgaranties.com"]) {
    for (const provider of ["apple", "lovable", "google"]) {
      const state = randomBytes(32).toString("hex");
      const params = new URLSearchParams({
        provider,
        state,
        redirect_uri: origin + "/native-oauth-callback.html",
      });
      const r = await mf.dispatchFetch(origin + "/~oauth/initiate?" + params, {
        redirect: "manual",
      });
      console.log("start", origin, provider, r.status);
      assert.equal(r.status, 303);
      const u = new URL(r.headers.get("location"));
      assert.equal(u.origin, paris);
      assert.equal(u.pathname, "/auth/v1/authorize");
      assert.equal(
        u.searchParams.get("provider"),
        provider === "lovable" ? "custom:lovable" : provider,
      );
      assert.equal(u.searchParams.get("redirect_to"), origin + "/api/ios/return");
      assert.equal(
        u.searchParams.get("code_challenge"),
        Buffer.from(state, "hex").toString("base64url"),
      );
      assert.match(r.headers.get("cache-control"), /no-store/);
      const cookie = r.headers.get("set-cookie").split(";")[0];
      const b = await mf.dispatchFetch(origin + "/api/ios/return?code=fictif", {
        redirect: "manual",
        headers: { cookie },
      });
      assert.equal(b.status, 303);
      assert.equal(
        b.headers.get("location"),
        "com.mesgaranties.app://oauth-callback#state=" + state + "&code=fictif",
      );
      assert.match(b.headers.get("set-cookie"), /Max-Age=0/);
      const d = await mf.dispatchFetch(origin + "/api/ios/return?code=fictif", {
        redirect: "manual",
      });
      assert.equal(d.status, 400);
    }
    const a = await mf.dispatchFetch(origin + "/auth", { redirect: "manual" });
    console.log("auth", a.status);
    assert.equal(a.status, 200);
    assert.match(await a.text(), /Bon retour/);
  }
  const notify = async (environment = "Production", secret = token) => {
    const signedPayload = jws({
      data: { environment, signedTransactionInfo: jws({ originalTransactionId }) },
    });
    const r = await mf.dispatchFetch(
      "https://mesgaranties.com/api/apple/notifications?token=" + secret,
      {
        method: "POST",
        body: JSON.stringify({ signedPayload }),
        headers: { "Content-Type": "application/json" },
        redirect: "manual",
      },
    );
    await r.text();
    return r.status;
  };
  const baseline = calls.length;
  assert.equal(await notify("Production", "wrong"), 404);
  assert.equal(await notify("Sandbox"), 204);
  assert.equal(calls.length, baseline);
  console.log("Sandbox ignored and invalid token refused");
  for (const tier of ["solo", "famille", "titane"])
    for (const term of ["monthly", "yearly"]) {
      product = tier + "." + term;
      const n = writes.length;
      const status = await notify();
      console.log(product, status, calls.slice(-4));
      assert.equal(status, 204);
      assert.equal(writes.length, n + 1);
      assert.equal(writes.at(-1)._plan, tier);
      assert.equal(writes.at(-1)._active, true);
      assert.equal(writes.at(-1)._household_id, home);
      assert.equal(closed.length, n + 1);
      assert.equal(closed.at(-1)._product, product);
    }
  failApple = true;
  assert.equal(await notify(), 503);
  failApple = false;
  badUser = true;
  assert.equal(await notify(), 503);
  assert.equal(writes.length, 6);
  console.log("OK including Apple outage and user mismatch");
} finally {
  await mf.dispose();
}
