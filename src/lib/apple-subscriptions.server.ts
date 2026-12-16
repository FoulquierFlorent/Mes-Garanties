import { STAGING_SUPABASE_URL } from "./staging-oauth-policy";
import { z } from "zod";
import type { PlanId } from "./plans";
import { canRecordStoreReviewPurchase, isStoreReviewDatabase } from "./store-review.server";
import { callStoreRpc, fromStoreTable } from "./store-db";

const bundleId = "com.mesgaranties.app";
const environments = {
  Production: "https://api.storekit.apple.com",
  Sandbox: "https://api.storekit-sandbox.apple.com",
} as const;

type Environment = keyof typeof environments;
type PaidPlan = Exclude<PlanId, "gratuit">;

const products = new Map<string, PaidPlan>(
  (["solo", "famille", "titane"] as const).flatMap((plan) =>
    ["monthly", "yearly"].map((period) => [`${bundleId}.${plan}.${period}`, plan] as const),
  ),
);

const statusResponse = z.object({
  bundleId: z.literal(bundleId),
  environment: z.enum(["Production", "Sandbox"]),
  data: z.array(
    z.object({
      lastTransactions: z.array(
        z.object({
          originalTransactionId: z.string(),
          status: z.number().int(),
          signedTransactionInfo: z.string(),
        }),
      ),
    }),
  ),
});

const transaction = z.object({
  bundleId: z.literal(bundleId),
  environment: z.enum(["Production", "Sandbox"]),
  originalTransactionId: z.string(),
  transactionId: z.string(),
  productId: z.string(),
  appAccountToken: z.string().uuid().optional(),
  inAppOwnershipType: z.literal("PURCHASED"),
  expiresDate: z.number().int(),
  purchaseDate: z.number().int().positive().optional(),
  originalPurchaseDate: z.number().int().positive().optional(),
  transactionReason: z.string().optional(),
  signedDate: z.number().int(),
  revocationDate: z.number().int().optional(),
  isUpgraded: z.boolean().optional(),
});

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
    char.charCodeAt(0),
  );
}

async function makeAppleBearerToken(): Promise<string> {
  const issuer = process.env["APPLE_STORE_ISSUER_ID"];
  const keyId = process.env["APPLE_STORE_KEY_ID"];
  const privateKey = process.env["APPLE_STORE_PRIVATE_KEY"];
  if (!issuer || !keyId || !privateKey) throw new Error("apple_store_not_configured");

  const encode = (value: object) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    encode({ alg: "ES256", kid: keyId, typ: "JWT" }),
    encode({ iss: issuer, iat: now, exp: now + 300, aud: "appstoreconnect-v1", bid: bundleId }),
  ].join(".");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    decodeBase64(
      privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, ""),
    ),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64url(new Uint8Array(signature))}`;
}

function readAppleTransaction(signedTransactionInfo: string) {
  const [header, payload, signature, extra] = signedTransactionInfo.split(".");
  if (!header || !payload || !signature || extra !== undefined)
    throw new Error("apple_store_invalid_transaction");
  return transaction.parse(JSON.parse(new TextDecoder().decode(decodeBase64(payload))));
}

export function readOriginalApplePurchase(
  response: unknown,
  expected: { environment: Environment; originalTransactionId: string; productId: string },
  userId: string,
) {
  const { signedTransactionInfo } = z.object({ signedTransactionInfo: z.string() }).parse(response);
  const payload = readAppleTransaction(signedTransactionInfo);
  if (
    payload.environment !== expected.environment ||
    payload.originalTransactionId !== expected.originalTransactionId ||
    payload.transactionId !== expected.originalTransactionId ||
    payload.productId !== expected.productId ||
    payload.appAccountToken?.toLowerCase() !== userId.toLowerCase() ||
    (payload.transactionReason !== undefined && payload.transactionReason !== "PURCHASE")
  )
    return;
  return payload.purchaseDate ?? payload.originalPurchaseDate;
}

// Only call this with a response fetched directly from Apple's fixed HTTPS API.
// A JWS supplied by an app or notification is not a trusted response.
export function readAppleSubscription(
  response: unknown,
  environment: Environment,
  originalTransactionId: string,
  userId: string,
  now = Date.now(),
) {
  const result = statusResponse.parse(response);
  if (result.environment !== environment) throw new Error("apple_store_environment_mismatch");

  const entries = result.data
    .flatMap((group) => group.lastTransactions)
    .filter((entry) => entry.originalTransactionId === originalTransactionId);
  if (entries.length !== 1) return null;

  const [entry] = entries;
  if (!entry) return null;
  const payload = readAppleTransaction(entry.signedTransactionInfo);
  const plan = products.get(payload.productId);
  if (
    !plan ||
    payload.environment !== environment ||
    payload.originalTransactionId !== originalTransactionId ||
    payload.appAccountToken?.toLowerCase() !== userId.toLowerCase()
  )
    return null;

  return {
    originalTransactionId,
    environment,
    transactionId: payload.transactionId,
    productId: payload.productId,
    plan,
    status: entry.status,
    expiresAt: payload.expiresDate,
    signedAt: payload.signedDate,
    purchasedAt: payload.originalPurchaseDate,
    currentPurchaseAt: payload.purchaseDate,
    checkoutPurchaseAt:
      payload.transactionReason === "PURCHASE"
        ? payload.purchaseDate
        : payload.transactionReason === undefined && payload.transactionId === originalTransactionId
          ? (payload.purchaseDate ?? payload.originalPurchaseDate)
          : undefined,
    active:
      entry.status === 1 &&
      payload.expiresDate > now &&
      payload.revocationDate === undefined &&
      payload.isUpgraded !== true,
  };
}

function isAppleSandboxEnabled(env = process.env) {
  return (
    env["APPLE_STORE_SANDBOX_ENABLED"] === "true" &&
    env["SUPABASE_URL"]?.replace(/\/+$/, "") === STAGING_SUPABASE_URL &&
    isStoreReviewDatabase(env)
  );
}

export function assertAppleStoreAccess(userId: string, env = process.env) {
  const configured = env["APPLE_STORE_ENVIRONMENT"] ?? "Production";
  const staging = env["SUPABASE_URL"]?.replace(/\/+$/, "") === STAGING_SUPABASE_URL;
  if (configured !== "Production" && configured !== "Sandbox")
    throw new Error("apple_store_invalid_environment");
  if (
    configured === "Sandbox"
      ? !isAppleSandboxEnabled(env) || !canRecordStoreReviewPurchase(userId, env)
      : staging
  ) {
    throw new Error("apple_store_sandbox_access_refused");
  }
  return configured;
}

export async function checkAppleStoreConfiguration(userId: string) {
  const environment = assertAppleStoreAccess(userId);
  // A restore-only demonstration must also refuse a direct checkout request.
  const allowed =
    environment === "Production"
      ? process.env["APPLE_STORE_PURCHASES_ENABLED"] === "true"
      : import.meta.env["VITE_ENABLE_APPLE_PURCHASES"] === "true";
  if (!allowed) {
    throw new Error("apple_store_checkout_disabled");
  }
  await makeAppleBearerToken();
}

export async function verifyAppleSubscription(originalTransactionId: string, userId: string) {
  if (!/^\d{1,32}$/.test(originalTransactionId))
    throw new Error("apple_store_invalid_transaction_id");
  const configured = assertAppleStoreAccess(userId);
  const response = await fetch(
    `${environments[configured]}/inApps/v1/subscriptions/${originalTransactionId}`,
    {
      headers: {
        Authorization: `Bearer ${await makeAppleBearerToken()}`,
        Accept: "application/json",
      },
      // Some production Workers reject "error" before sending. Never follow a redirect.
      redirect: configured === "Production" ? "manual" : "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error("apple_store_verification_unavailable");
  return readAppleSubscription(await response.json(), configured, originalTransactionId, userId);
}

export async function recordAppleSubscription(
  subscription: NonNullable<Awaited<ReturnType<typeof verifyAppleSubscription>>>,
  householdId: string,
  purchaserId: string,
  checkedAt: Date,
  reservationId?: string,
) {
  if (subscription.environment !== assertAppleStoreAccess(purchaserId)) {
    throw new Error("apple_store_environment_mismatch");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: plan, error } = await callStoreRpc(
    supabaseAdmin,
    "record_apple_household_entitlement",
    {
      _household_id: householdId,
      _purchaser_id: purchaserId,
      _original_transaction_id: subscription.originalTransactionId,
      _plan: subscription.plan,
      _active: subscription.active,
      _expires_at: new Date(subscription.expiresAt).toISOString(),
      _signed_at: new Date(subscription.signedAt).toISOString(),
      _checked_at: checkedAt.toISOString(),
    },
  );
  if (error) throw new Error("apple_household_entitlement_not_saved");
  const terminal = subscription.status === 2 || subscription.status === 5;
  if (!subscription.active && !terminal) return plan;

  const product = subscription.productId.slice(bundleId.length + 1);
  let purchasedAt = subscription.checkoutPurchaseAt;
  if (purchasedAt === undefined) {
    // A renewal is not evidence that a checkout occurred on the renewal date.
    // Look up the initial purchase only when a matching reservation is still open.
    const { data: reservation, error: reservationError } = await fromStoreTable(
      supabaseAdmin,
      "store_checkout_reservations",
    )
      .select("household_id, purchaser_id")
      .eq("household_id", householdId)
      .eq("purchaser_id", purchaserId)
      .eq("store", "apple")
      .eq("product", product)
      .is("resolved_at", null)
      .maybeSingle();
    if (reservationError) {
      console.warn("Could not check the Apple checkout reservation", reservationError.code);
    } else if (reservation) {
      try {
        const response = await fetch(
          `${environments[subscription.environment]}/inApps/v1/transactions/${subscription.originalTransactionId}`,
          {
            headers: {
              Authorization: `Bearer ${await makeAppleBearerToken()}`,
              Accept: "application/json",
            },
            redirect: subscription.environment === "Production" ? "manual" : "error",
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (response.ok) {
          purchasedAt = readOriginalApplePurchase(await response.json(), subscription, purchaserId);
        } else {
          console.warn("Apple original purchase lookup failed", response.status);
        }
      } catch {
        console.warn("Apple original purchase could not be verified");
      }
    }
  }
  if (purchasedAt !== undefined) {
    const { reconcileStoreCheckout } = await import("./store-checkout.server");
    await reconcileStoreCheckout({
      householdId,
      purchaserId,
      store: "apple",
      product,
      transactionKey: subscription.originalTransactionId,
      purchasedAt,
      terminal,
      ...(reservationId && { reservationId }),
    });
  }
  return plan;
}

function readNotificationHint(payload: string) {
  const readPayload = (jws: string) => {
    const [, content] = jws.split(".");
    if (!content) throw new Error("apple_notification_invalid");
    return JSON.parse(new TextDecoder().decode(decodeBase64(content))) as unknown;
  };
  const event = z
    .object({
      data: z
        .object({
          environment: z.enum(["Production", "Sandbox"]),
          signedTransactionInfo: z.string().optional(),
        })
        .optional(),
    })
    .parse(readPayload(payload));
  const staging = process.env["SUPABASE_URL"]?.replace(/\/+$/, "") === STAGING_SUPABASE_URL;
  if (
    !event.data?.signedTransactionInfo ||
    event.data.environment !== (process.env["APPLE_STORE_ENVIRONMENT"] ?? "Production") ||
    (event.data.environment === "Sandbox" ? !isAppleSandboxEnabled() : staging)
  )
    return null;
  const hint = z
    .object({ originalTransactionId: z.string().regex(/^\d{1,32}$/) })
    .parse(readPayload(event.data.signedTransactionInfo));
  return hint.originalTransactionId;
}

export async function refreshAppleSubscriptionFromNotification(signedPayload: string) {
  const originalTransactionId = readNotificationHint(signedPayload);
  if (!originalTransactionId) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await fromStoreTable(supabaseAdmin, "apple_household_entitlements")
    .select("household_id, purchaser_id")
    .eq("original_transaction_id", originalTransactionId)
    .maybeSingle();
  if (error) throw new Error("apple_notification_lookup_failed");
  if (!data) return;
  if (
    process.env["APPLE_STORE_ENVIRONMENT"] === "Sandbox" &&
    !canRecordStoreReviewPurchase(data.purchaser_id)
  )
    return;

  const checkedAt = new Date();
  // Notification contents only identify the record. Apple’s HTTPS API supplies all entitlement fields.
  const subscription = await verifyAppleSubscription(originalTransactionId, data.purchaser_id);
  if (!subscription) throw new Error("apple_notification_verification_failed");
  await recordAppleSubscription(subscription, data.household_id, data.purchaser_id, checkedAt);
}

export async function isAppleNotificationToken(value: string | null) {
  const configured = process.env["APPLE_STORE_NOTIFICATION_TOKEN"];
  if (
    !configured ||
    !/^[a-zA-Z0-9_-]{43,128}$/.test(configured) ||
    !value ||
    !/^[a-zA-Z0-9_-]{43,128}$/.test(value)
  )
    return false;
  const encoder = new TextEncoder();
  const [expected, received] = await Promise.all(
    [configured, value].map(
      async (token) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))),
    ),
  );
  if (!expected || !received) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= (expected[i] ?? 0) ^ (received[i] ?? 0);
  }
  return difference === 0;
}

// Temporary check restricted to a single authorized preview session.
export async function checkDelivery(action: "ready" | "test"): Promise<string> {
  if (Date.now() >= 1797429580939) return "Test indisponible";
  if ((process.env["APPLE_STORE_ENVIRONMENT"] ?? "Production") !== "Production" ||
      process.env["APPLE_STORE_SANDBOX_ENABLED"] === "true" ||
      process.env["SUPABASE_URL"]?.replace(/\/+$/, "") === STAGING_SUPABASE_URL)
    return "Environnement incompatible";
  if (process.env["APPLE_STORE_PURCHASES_ENABLED"] !== "false") return "Arrêt · vérifier le blocage des ventes";
  if (!await isAppleNotificationToken(process.env["APPLE_STORE_NOTIFICATION_TOKEN"] ?? null))
    return "Format de la configuration de notification incorrect";
  let phase = "signature locale";
  try {
    const jwt = await makeAppleBearerToken();
    if (action === "ready") return "Prêt";
    const url = "https://api.storekit.apple.com/inApps/v1/notifications/test";
    const headers = {Authorization:"Bearer "+jwt, Accept:"application/json"};
    phase = "préparation du POST";
    const post = new Request(url, {method:"POST", headers, redirect:"manual", signal:AbortSignal.timeout(9000)});
    phase = "connexion au serveur Apple";
    const r = await fetch(post);
    if (!r.ok) return "Demande Apple · HTTP "+r.status;
    phase = "lecture de la référence après acceptation";
    const receipt = await r.json() as {testNotificationToken?:unknown};
    const token = receipt.testNotificationToken;
    if (typeof token!=="string" || token.length<1 || token.length>4096 || token==="." || token==="..")
      return "Demande acceptée · référence indisponible";
    const statusUrl = url+"/"+encodeURIComponent(token);
    let last = "En attente";
    for (const delay of [1000,2000,3000,4000,6000,8000]) {
      await new Promise(resolve=>setTimeout(resolve,delay));
      phase="lecture du statut après acceptation";
      const status = await fetch(statusUrl, {
        method:"GET", headers:{...headers,Authorization:"Bearer "+await makeAppleBearerToken()},
        redirect:"manual",signal:AbortSignal.timeout(5000)
      });
      if(!status.ok) {
        last="Statut Apple · HTTP "+status.status;
        if(status.status===404 || status.status>=500) continue;
        break;
      }
      const result=await status.json() as {sendAttempts?:{sendAttemptResult?:string}[]};
      const attempts=result.sendAttempts;
      if(!Array.isArray(attempts) || !attempts.length) continue;
      if(attempts.some(a=>a.sendAttemptResult==="SUCCESS")) return "Livraison Apple · SUCCESS";
      const code=attempts.at(-1)?.sendAttemptResult;
      last=typeof code==="string" && /^[A-Z_]{1,70}$/.test(code) ? code : "État non reconnu";
      break;
    }
    return "Demande acceptée · "+last;
  } catch(e) {
    return "Interruption · "+phase+" · "+(e instanceof TypeError ? "TypeError" : e instanceof DOMException && e.name==="TimeoutError" ? "Délai" : "Autre");
  }
}
