import type { User } from "@supabase/supabase-js";

import { hasAppleIdentity } from "./account-deletion";

function claimsFromAppleTokenResponse(idToken: unknown) {
  // The token comes directly from Apple's authenticated HTTPS token endpoint.
  // Never use a client-supplied ID token to authorize revocation.
  if (typeof idToken !== "string") return null;
  try {
    const [, payload] = idToken.split(".");
    if (!payload) return null;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64)) as { iss?: string; aud?: string; sub?: string; exp?: number };
  } catch {
    return null;
  }
}

export async function revokeAppleSignIn(
  user: User,
  refreshToken?: string,
  env = process.env,
  request = fetch,
): Promise<"not_linked" | "revoked" | "manual"> {
  if (!hasAppleIdentity(user)) return "not_linked";
  const appleSubjects =
    user.identities
      ?.filter((identity) => identity.provider === "apple")
      .map((identity) => identity.identity_data?.["sub"] ?? identity.id) ?? [];
  const clientId = env["APPLE_SIGN_IN_CLIENT_ID"];
  const clientSecret = env["APPLE_SIGN_IN_CLIENT_SECRET"];
  if (!refreshToken || !appleSubjects.length || !clientId || !clientSecret) return "manual";

  try {
    const client = { client_id: clientId, client_secret: clientSecret };
    const post = (path: "token" | "revoke", fields: Record<string, string>) =>
      request("https://appleid.apple.com/auth/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...client, ...fields }),
        // Never follow redirects with credentials. Both callers reject non-2xx responses.
        redirect: env["APPLE_STORE_ENVIRONMENT"] === "Sandbox" ? "error" : "manual",
        signal: AbortSignal.timeout(6000),
      });
    // Exchanging first binds the supplied refresh token to the authenticated
    // account's Apple subject and to the configured Sign in with Apple client.
    const exchange = await post("token", {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    if (!exchange.ok) return "manual";
    const tokens = (await exchange.json()) as { id_token?: unknown };
    const claims = claimsFromAppleTokenResponse(tokens.id_token);
    if (
      claims?.iss !== "https://appleid.apple.com" ||
      claims.aud !== clientId ||
      typeof claims.exp !== "number" ||
      claims.exp <= Date.now() / 1000 ||
      typeof claims.sub !== "string" ||
      !appleSubjects.includes(claims.sub)
    )
      return "manual";
    const response = await post("revoke", {
      token: refreshToken,
      token_type_hint: "refresh_token",
    });
    return response.ok ? "revoked" : "manual";
  } catch {
    // Deletion remains available even if Apple has no usable grant or is unavailable.
    return "manual";
  }
}
