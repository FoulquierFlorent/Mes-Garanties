import { parisConfigured } from "./paris-auth";
import { rememberAppleProviderRefreshToken } from "./apple-provider-session";
import { registerPlugin, Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import type { OAuthProvider, OAuthResult } from "@/lib/mobile-auth";
import { isStagingOrigin } from "@/lib/staging-oauth-policy";

export const IOS_OAUTH_CALLBACK = "com.mesgaranties.app://oauth-callback";
interface IOSOAuthPlugin {
  authenticate(options: { url: string }): Promise<{ url?: string; cancelled?: boolean }>;
}
const IOSOAuth = registerPlugin<IOSOAuthPlugin>("MesGarantiesOAuth");
let active = false;

// Only a response captured by ASWebAuthenticationSession is accepted, never appUrlOpen.
export function readIOSOAuthResponse(url: string, state: string) {
  const callback = new URL(url);
  if (callback.protocol !== "com.mesgaranties.app:" || callback.hostname !== "oauth-callback" ||
      callback.pathname !== "" || callback.search !== "" || callback.username || callback.password || callback.port) {
    throw new Error("invalid_callback");
  }
  const params = new URLSearchParams(callback.hash.slice(1));
  if (params.getAll("state").length !== 1 || params.get("state") !== state) throw new Error("invalid_state");
  if (params.has("error")) throw new Error("provider_error");
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token || params.getAll("access_token").length !== 1 ||
      params.getAll("refresh_token").length !== 1) throw new Error("missing_tokens");
  const providerRefreshToken = params.get("provider_refresh_token");
  return {
    access_token,
    refresh_token,
    ...(params.getAll("provider_refresh_token").length === 1 && providerRefreshToken && { providerRefreshToken }),
  };
}

export async function signInWithIOSOAuth(provider: OAuthProvider): Promise<OAuthResult> {
  if (active) return { error: new Error("oauth_busy") };
  if (!Capacitor.isPluginAvailable("MesGarantiesOAuth")) return { error: new Error("ios_update_required") };
  active = true;
  try {
    const origin = window.location.origin;
    if (parisConfigured()) {
      const { beginParis } = await import("./paris-login");
      return await beginParis(provider, options => IOSOAuth.authenticate(options));
    }
    if (isStagingOrigin(origin)) {
      const { signInWithStagingIOSOAuth } = await import("@/lib/staging-ios-oauth");
      return await signInWithStagingIOSOAuth(provider);
    }
    if (origin !== "https://mesgaranties.com" && origin !== "https://www.mesgaranties.com") {
      throw new Error("invalid_origin");
    }
    const state = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    // HTTPS return is already allow-listed. The isolated relay only hands the fragment
    // to the initiating system session; it neither initializes auth nor stores tokens.
    const params = new URLSearchParams({ provider, state, redirect_uri: `${origin}/native-oauth-callback.html` });
    const result = await IOSOAuth.authenticate({ url: `${origin}/~oauth/initiate?${params}` });
    if (result.cancelled) return { cancelled: true };
    if (!result.url) throw new Error("missing_callback");
    const { providerRefreshToken, ...tokens } = readIOSOAuthResponse(result.url, state);
    const { data, error } = await supabase.auth.setSession(tokens);
    if (error || !data.session) throw new Error("session_failed");
    if (provider === "apple" && providerRefreshToken && data.session.user) {
      rememberAppleProviderRefreshToken(data.session.user.id, providerRefreshToken);
    }
    // A provider grant, when present, stays briefly in memory for account deletion.
    return { redirected: false };
  } catch (error) {
    // Never expose provider errors, callback URLs or tokens to logs/toasts.
    return { error: new Error(error instanceof Error && error.message === "ios_update_required" ? "ios_update_required" : "ios_oauth_failed") };
  } finally {
    active = false;
  }
}