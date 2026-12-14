import type { OAuthProvider } from "./mobile-auth";

export const PARIS = "https://cohfcprkwiszcenxzalg.supabase.co";
export const IOS_RETURN = "/api/ios/return";
export const NATIVE_RELAY = "/native-oauth-callback.html";
export const INITIATE = "/~oauth/initiate";
export const IOS_CALLBACK = "com.mesgaranties.app://oauth-callback";
export const validCode = (code: string) => /^[A-Za-z0-9._~-]{1,2048}$/.test(code);
export const validState = (state: string) => /^[0-9a-f]{64}$/.test(state);
export const productionOrigin = (origin: string) =>
  origin === "https://mesgaranties.com" || origin === "https://www.mesgaranties.com";

export function parisConfigured() {
  return import.meta.env["VITE_SUPABASE_URL"]?.replace(/\/+$/, "") === PARIS;
}

export function parisEnabled(origin: string) {
  return (
    productionOrigin(origin) &&
    parisConfigured() &&
    import.meta.env["VITE_MG_PARIS_AUTH"] === "true" &&
    /^sb_publishable_[a-zA-Z0-9_-]+$/.test(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "")
  );
}

export function providerName(provider: OAuthProvider) {
  if (provider === "lovable") return "custom:lovable";
  if (provider === "apple" || provider === "google") return provider;
  throw Error("unknown_provider");
}

// Build 8 only accepts a 64-digit hex state. The public S256 proof uses the
// same 32 bytes. The secret verifier never leaves the initiating client.
export function stateFromChallenge(challenge: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(challenge)) throw Error("invalid_challenge");
  const raw = atob(challenge.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const state = Array.from(raw, (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  if (challengeFromState(state) !== challenge) throw Error("invalid_challenge");
  return state;
}
export function challengeFromState(state: string) {
  if (!validState(state)) throw Error("invalid_state");
  const raw = String.fromCharCode(...(state.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
