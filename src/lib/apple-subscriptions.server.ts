import { z } from "zod";
import type { PlanId } from "./plans";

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
  data: z.array(z.object({
    lastTransactions: z.array(z.object({
      originalTransactionId: z.string(),
      status: z.number().int(),
      signedTransactionInfo: z.string(),
    })),
  })),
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
  signedDate: z.number().int(),
  revocationDate: z.number().int().optional(),
  isUpgraded: z.boolean().optional(),
});

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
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
    decodeBase64(privateKey.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "")),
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

  const entries = result.data.flatMap((group) => group.lastTransactions)
    .filter((entry) => entry.originalTransactionId === originalTransactionId);
  if (entries.length !== 1) return null;

  const [entry] = entries;
  if (!entry) return null;
  const [header, payloadSegment, signature, extra] = entry.signedTransactionInfo.split(".");
  if (!header || !payloadSegment || !signature || extra !== undefined) throw new Error("apple_store_invalid_transaction");

  const payload = transaction.parse(JSON.parse(new TextDecoder().decode(decodeBase64(payloadSegment))));
  const plan = products.get(payload.productId);
  if (!plan || payload.environment !== environment ||
      payload.originalTransactionId !== originalTransactionId ||
      payload.appAccountToken?.toLowerCase() !== userId.toLowerCase()) return null;

  return {
    originalTransactionId,
    environment,
    transactionId: payload.transactionId,
    productId: payload.productId,
    plan,
    status: entry.status,
    expiresAt: payload.expiresDate,
    signedAt: payload.signedDate,
    active: entry.status === 1 && payload.expiresDate > now &&
      payload.revocationDate === undefined && payload.isUpgraded !== true,
  };
}

export async function verifyAppleSubscription(originalTransactionId: string, userId: string) {
  if (!/^\d{1,32}$/.test(originalTransactionId)) throw new Error("apple_store_invalid_transaction_id");
  const configured = process.env["APPLE_STORE_ENVIRONMENT"] ?? "Production";
  if (configured !== "Production" && configured !== "Sandbox") {
    throw new Error("apple_store_invalid_environment");
  }

  const response = await fetch(
    `${environments[configured]}/inApps/v1/subscriptions/${originalTransactionId}`,
    {
      headers: { Authorization: `Bearer ${await makeAppleBearerToken()}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error("apple_store_verification_unavailable");
  return readAppleSubscription(await response.json(), configured, originalTransactionId, userId);
}
