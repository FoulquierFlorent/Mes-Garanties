import { z } from "zod";
import { refreshGooglePlaySubscription } from "./google-play-subscriptions.server";

const headerSchema = z.object({ alg: z.literal("RS256"), kid: z.string().min(1) });
const claimsSchema = z.object({
  iss: z.enum(["https://accounts.google.com", "accounts.google.com"]),
  aud: z.string(),
  exp: z.number().int(),
  iat: z.number().int(),
  email: z.string(),
  email_verified: z.literal(true),
});
const keysSchema = z.object({ keys: z.array(z.object({
  kid: z.string(), kty: z.literal("RSA"), n: z.string(), e: z.string(),
})) });
const envelope = z.object({ message: z.object({ data: z.string().min(1).max(64_000) }) });
const purchaseToken = z.string().regex(/^[a-zA-Z0-9_.~-]{1,2048}$/);
const notification = z.object({
  packageName: z.literal("com.mesgaranties.app"),
  subscriptionNotification: z.object({
    purchaseToken,
  }).optional(),
  voidedPurchaseNotification: z.object({
    purchaseToken,
    productType: z.number().int(),
  }).optional(),
});

function decode(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}
function readJSON(text: string): unknown {
  return JSON.parse(new TextDecoder().decode(decode(text)));
}

export async function authenticateGooglePlayNotification(authorization: string | null) {
  const audience = process.env["GOOGLE_PLAY_PUBSUB_AUDIENCE"];
  const email = process.env["GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT"];
  if (!audience || !email || !authorization?.startsWith("Bearer ") || authorization.length > 8192) return false;
  const [head, payload, signature, extra] = authorization.slice(7).split(".");
  if (!head || !payload || !signature || extra !== undefined) return false;
  const parsed = (() => {
    try {
      return {
        header: headerSchema.parse(readJSON(head)),
        claims: claimsSchema.parse(readJSON(payload)),
        signature: decode(signature),
      };
    } catch {
      return null;
    }
  })();
  if (!parsed) return false;
  const { header, claims } = parsed;
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== audience || claims.email !== email || claims.exp <= now || claims.iat > now + 60) return false;

  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("google_pubsub_keys_unavailable");
  const jwk = keysSchema.parse(await response.json()).keys.find((key) => key.kid === header.kid);
  if (!jwk) return false;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  return crypto.subtle.verify(algorithm, key, parsed.signature, new TextEncoder().encode(`${head}.${payload}`));
}

export async function handleGooglePlayNotification(body: unknown) {
  const message = envelope.parse(body);
  const event = notification.parse(readJSON(message.message.data));
  const token = event.subscriptionNotification?.purchaseToken ??
    (event.voidedPurchaseNotification?.productType === 1 ? event.voidedPurchaseNotification.purchaseToken : null);
  if (token) await refreshGooglePlaySubscription(token);
}
