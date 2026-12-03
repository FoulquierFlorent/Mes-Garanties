import { rememberAppleProviderRefreshToken } from "./apple-provider-session";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { registerPlugin } from "@capacitor/core";
import type { OAuthProvider, OAuthResult } from "@/lib/mobile-auth";
import { STAGING_CALLBACK, STAGING_SUPABASE_URL, isStagingOrigin, readStagingOAuthCode, validateStagingAuthorizeUrl } from "@/lib/staging-oauth-policy";

interface StagingPlugin {
  authenticateStaging(options: { url: string }): Promise<{ url?: string; cancelled?: boolean }>;
}
const Native = registerPlugin<StagingPlugin>("MesGarantiesOAuth");

// Only the explicitly enabled preproduction iOS path uses this SDK client.
// A dedicated in-memory PKCE storage avoids changing the existing login/signup flow.
// Only the final verified Supabase session is installed in the existing client.
export async function signInWithStagingIOSOAuth(provider: OAuthProvider): Promise<OAuthResult> {
  if (!isStagingOrigin(window.location.origin) || import.meta.env["VITE_STAGING_OAUTH_ENABLED"] !== "true" ||
      (provider !== "apple" && provider !== "google")) {
    return { error: new Error("staging_oauth_disabled") };
  }
  const url = String(import.meta.env["VITE_SUPABASE_URL"] ?? "").replace(/\/+$/, "");
  const key = String(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "");
  if (url !== STAGING_SUPABASE_URL || !key.startsWith("sb_publishable_")) {
    return { error: new Error("invalid_staging_backend") };
  }
  try {
    const temporary = createClient(url, key, {
      auth: {
        flowType: "pkce", persistSession: false, autoRefreshToken: false,
        detectSessionInUrl: false, storageKey: "mg-staging-ios-pkce",
      },
      global: { fetch: (input, init) => {
        const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
        new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
        if (key.startsWith("sb_publishable_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        return fetch(input, { ...init, headers });
      } },
    });
    const { data: start, error: startError } = await temporary.auth.signInWithOAuth({
      provider, options: { redirectTo: STAGING_CALLBACK, skipBrowserRedirect: true },
    });
    if (startError || !start.url) throw new Error("staging_oauth_start_failed");
    const authorizeUrl = validateStagingAuthorizeUrl(start.url, provider);
    const result = await Native.authenticateStaging({ url: authorizeUrl });
    if (result.cancelled) return { cancelled: true };
    if (!result.url) throw new Error("staging_oauth_missing_callback");
    const code = readStagingOAuthCode(result.url);
    const { data, error } = await temporary.auth.exchangeCodeForSession(code);
    if (error || !data.session) throw new Error("staging_oauth_exchange_failed");
    const installed = await supabase.auth.setSession({
      access_token: data.session.access_token, refresh_token: data.session.refresh_token,
    });
    if (installed.error || !installed.data.session) throw new Error("staging_oauth_install_failed");
    if (provider === "apple" && data.session.provider_refresh_token) {
      rememberAppleProviderRefreshToken(installed.data.session.user.id, data.session.provider_refresh_token);
    }
    return { redirected: false };
  } catch (error) {
    const nativeCode = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    return { error: new Error(nativeCode === "UNIMPLEMENTED" ? "ios_update_required" : "staging_oauth_failed") };
  }
}
