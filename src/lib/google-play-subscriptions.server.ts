import { z } from "zod";
import { canRecordStoreReviewPurchase } from "./store-review.server";
import { STAGING_SUPABASE_URL } from "./staging-oauth-policy";
import { callStoreRpc, fromStoreTable } from "./store-db";

const packageName = "com.mesgaranties.app";
const publisherScope = "https://www.googleapis.com/auth/androidpublisher";
const tokenEndpoint = "https://oauth2.googleapis.com/token";

// The staging Worker may display the catalog before a license tester is enrolled.
export function assertGooglePlayStagingTester(userId: string, env = process.env) {
  const staging = env["SUPABASE_URL"] === STAGING_SUPABASE_URL;
  const testOnly = env["GOOGLE_PLAY_TEST_ONLY"] === "true";
  if (!staging && !testOnly) return;
  const approved = env["GOOGLE_PLAY_LICENSE_TEST_USER_IDS"]?.split(",").map(id => id.trim().toLowerCase());
  if (!staging || !testOnly || !canRecordStoreReviewPurchase(userId, env) ||
      !approved?.includes(userId.toLowerCase()) ||
      !env["GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL"] || !env["GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY"] ||
      (env["GOOGLE_PLAY_ACCOUNT_REFERENCE_KEY"]?.length ?? 0) < 32) {
    throw new Error("google_play_test_checkout_unavailable");
  }
}

const subscription = z.object({
  subscriptionState: z.string(),
  acknowledgementState: z.string(),
  linkedPurchaseToken: z.string().optional(),
  startTime: z.string().datetime({ offset: true }).optional(),
  testPurchase: z.object({}).optional(),
  externalAccountIdentifiers: z.object({ obfuscatedExternalAccountId: z.string().optional() }).optional(),
  lineItems: z.array(z.object({
    productId: z.enum(["solo", "famille", "titane"]),
    expiryTime: z.string().datetime({ offset: true }).optional(),
    offerDetails: z.object({
      basePlanId: z.enum(["monthly", "yearly"]),
    }),
  })),
});

const paidStates = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  "SUBSCRIPTION_STATE_CANCELED",
]);

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function googlePlayAccountReference(userId: string, householdId: string): Promise<string> {
  const secret = process.env["GOOGLE_PLAY_ACCOUNT_REFERENCE_KEY"];
  if (!secret || secret.length < 32) throw new Error("google_play_account_key_not_configured");
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, encoder.encode(`${userId.toLowerCase()}:${householdId.toLowerCase()}`),
  ));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function googleAccessToken(): Promise<string> {
  const clientEmail = process.env["GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL"];
  const privateKey = process.env["GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY"];
  if (!clientEmail || !privateKey) throw new Error("google_play_not_configured");

  const encode = (value: object) => base64url(encoder.encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1000);
  const assertion = [
    encode({ alg: "RS256", typ: "JWT" }),
    encode({ iss: clientEmail, scope: publisherScope, aud: tokenEndpoint, iat: now, exp: now + 300 }),
  ].join(".");
  const keyBytes = Uint8Array.from(
    atob(privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "")),
    (char) => char.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8", keyBytes, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(assertion)));
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${assertion}.${base64url(signature)}`,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("google_play_auth_unavailable");
  return z.object({ access_token: z.string().min(1) }).parse(await response.json()).access_token;
}

// Only pass responses retrieved directly from the authenticated Google Play API.
export function readGooglePlaySubscription(response: unknown, accountReference: string, now = Date.now()) {
  const purchase = subscription.safeParse(response);
  if (!purchase.success || purchase.data.externalAccountIdentifiers?.obfuscatedExternalAccountId !== accountReference) {
    return null;
  }
  const { data } = purchase;
  if (data.lineItems.length !== 1) return null;
  const [line] = data.lineItems;
  if (!line) return null;
  const expiresAt = line.expiryTime ? Date.parse(line.expiryTime) : null;
  const isTest = data.testPurchase !== undefined;
  return {
    plan: line.productId,
    period: line.offerDetails.basePlanId,
    expiresAt,
    isTest,
    state: data.subscriptionState,
    active: !isTest && paidStates.has(data.subscriptionState) && expiresAt !== null && expiresAt > now,
    acknowledged: data.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    linkedPurchaseToken: data.linkedPurchaseToken,
    purchasedAt: data.startTime ? Date.parse(data.startTime) : undefined,
  };
}

export async function verifyGooglePlaySubscription(purchaseToken: string, userId: string, householdId: string) {
  if (!/^[a-zA-Z0-9_.~-]{1,2048}$/.test(purchaseToken)) throw new Error("google_play_invalid_purchase_token");
  const [accessToken, accountReference] = await Promise.all([
    googleAccessToken(), googlePlayAccountReference(userId, householdId),
  ]);
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error("google_play_verification_unavailable");
  const verified = readGooglePlaySubscription(await response.json(), accountReference);
  if (process.env["GOOGLE_PLAY_TEST_ONLY"] === "true" || process.env["SUPABASE_URL"] === STAGING_SUPABASE_URL) {
    assertGooglePlayStagingTester(userId);
    if (!verified?.isTest) return null;
  }
  return verified;
}

export function canReplaceGooglePlaySubscription(
  purchase: NonNullable<ReturnType<typeof readGooglePlaySubscription>>,
  effectivePlan: string,
  userId: string,
  now = Date.now(),
) {
  return purchase.plan === effectivePlan && purchase.acknowledged &&
    (purchase.state === "SUBSCRIPTION_STATE_ACTIVE" || purchase.state === "SUBSCRIPTION_STATE_CANCELED") &&
    purchase.expiresAt !== null && purchase.expiresAt > now &&
    (!purchase.isTest || canRecordStoreReviewPurchase(userId));
}

export async function googlePlayTokenHash(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function acknowledgeGooglePlaySubscription(purchaseToken: string, plan: string) {
  const accessToken = await googleAccessToken();
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/purchases/subscriptions/${encodeURIComponent(plan)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error("google_play_acknowledgement_failed");
}

export async function recordGooglePlaySubscription(
  token: string, purchase: NonNullable<ReturnType<typeof readGooglePlaySubscription>>,
  userId: string, householdId: string, checkedAt: string,
) {
  let active = purchase.active;
  if (purchase.isTest) {
    if (!canRecordStoreReviewPurchase(userId)) throw new Error("google_play_test_write_refused");
    active = paidStates.has(purchase.state) && purchase.expiresAt !== null && purchase.expiresAt > Date.now();
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const tokenHash = await googlePlayTokenHash(token);
  const { error } = await callStoreRpc(supabaseAdmin, "record_google_play_household_entitlement", {
    _household_id: householdId,
    _purchaser_id: userId,
    _token_hash: tokenHash,
    _linked_hash: purchase.linkedPurchaseToken ? await googlePlayTokenHash(purchase.linkedPurchaseToken) : null,
    _plan: purchase.plan,
    _active: active,
    _expires_at: purchase.expiresAt === null ? null : new Date(purchase.expiresAt).toISOString(),
    _checked_at: checkedAt,
  });
  if (error) throw new Error("google_play_entitlement_not_saved");
  const terminal = purchase.state === "SUBSCRIPTION_STATE_EXPIRED" || purchase.state === "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED";
  if ((active || terminal) && purchase.purchasedAt !== undefined) {
    const { reconcileStoreCheckout } = await import("./store-checkout.server");
    await reconcileStoreCheckout({
      householdId, purchaserId: userId, store: "google",
      product: `${purchase.plan}.${purchase.period}`,
      transactionKey: tokenHash, purchasedAt: purchase.purchasedAt, terminal,
    });
  }
  return active;
}

export async function refreshGooglePlaySubscription(token: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await fromStoreTable(supabaseAdmin, "google_play_household_entitlements")
    .select("household_id, purchaser_id").eq("token_hash", await googlePlayTokenHash(token))
    .eq("superseded", false).maybeSingle();
  if (error) throw new Error("google_play_entitlement_lookup_failed");
  if (!data) return;

  const checkedAt = new Date().toISOString();
  const purchase = await verifyGooglePlaySubscription(token, data.purchaser_id, data.household_id);
  if (!purchase) throw new Error("google_play_notification_verification_failed");
  if (purchase.isTest && !canRecordStoreReviewPurchase(data.purchaser_id)) return;
  const active = await recordGooglePlaySubscription(token, purchase, data.purchaser_id, data.household_id, checkedAt);
  if (active && !purchase.acknowledged) await acknowledgeGooglePlaySubscription(token, purchase.plan);
}
