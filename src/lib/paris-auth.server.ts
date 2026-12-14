import {
  PARIS,
  IOS_RETURN,
  INITIATE,
  NATIVE_RELAY,
  IOS_CALLBACK,
  challengeFromState,
  productionOrigin,
  providerName,
  validState,
  validCode,
} from "./paris-auth";

// This route is served by our origin only after explicit configuration.
// The two permitted origins are distinct. Never trust a forwarded hostname.
const cookie = "__Host-mg8-pkce";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
function reply(location: string, state = "") {
  const maxAge = state ? 300 : 0;
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      Location: location,
      "Set-Cookie":
        cookie + "=" + state + "; Max-Age=" + maxAge + "; Path=/; Secure; HttpOnly; SameSite=Lax",
    },
  });
}
export function parisBridge(request: Request, env: Record<string, unknown>): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== INITIATE && url.pathname !== IOS_RETURN) return null;
  if (url.pathname === INITIATE && env["SUPABASE_URL"] !== PARIS && env["MG_PARIS_AUTH"] !== "true")
    return null;
  if (
    env["MG_PARIS_AUTH"] !== "true" ||
    env["SUPABASE_URL"] !== PARIS ||
    !productionOrigin(url.origin) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    return new Response(null, { status: 404, headers });
  }
  const invalid = () => new Response(null, { status: 400, headers });
  if (request.method !== "GET") return invalid();
  const p = url.searchParams;
  if (url.pathname === INITIATE) {
    const state = p.get("state") ?? "";
    const provider = p.get("provider");
    if (
      p.size !== 3 ||
      !validState(state) ||
      (provider !== "apple" && provider !== "google" && provider !== "lovable") ||
      p.get("redirect_uri") !== url.origin + NATIVE_RELAY
    )
      return invalid();
    const target = new URL("/auth/v1/authorize", PARIS);
    target.search = new URLSearchParams({
      provider: providerName(provider),
      redirect_to: url.origin + IOS_RETURN,
      code_challenge_method: "s256",
      code_challenge: challengeFromState(state),
    }).toString();
    return reply(target.href, state);
  }
  const values = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(cookie + "="));
  const state = values[0]?.slice(cookie.length + 1) ?? "";
  if (values.length !== 1 || !validState(state)) return invalid();
  const code = p.get("code") ?? "";
  // Only ASWebAuthenticationSession can complete the attempt. Never relay
  // access tokens, custom URLs or error details received from the provider.
  const response =
    p.size === 1 && validCode(code) ? { state, code } : { state, error: "cancelled" };
  return reply(IOS_CALLBACK + "#" + new URLSearchParams(response).toString());
}
