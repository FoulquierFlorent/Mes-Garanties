import { parisConfigured } from "./paris-auth";
import { lovable } from "@/integrations/lovable/index";
import { isNativeApp, type AppPlatform } from "@/lib/platform";

export type OAuthProvider = "google" | "apple" | "lovable";

export interface OAuthResult {
  error?: unknown;
  redirected?: boolean;
  cancelled?: boolean;
}

export type NativeOAuthHandler = (
  provider: OAuthProvider,
  platform: Exclude<AppPlatform, "web">,
) => Promise<OAuthResult>;

let nativeOAuthHandler: NativeOAuthHandler | null = null;

/**
 * Allows the Capacitor mobile layer (Step 2) to register an official native OAuth
 * handler (e.g. Chrome Custom Tabs / ASWebAuthenticationSession or native Google Sign-In)
 * without altering web authentication.
 */
export function registerNativeOAuthHandler(handler: NativeOAuthHandler | null): void {
  nativeOAuthHandler = handler;
}

/**
 * Signs in with Google, Apple or Lovable.
 * - On web: uses Lovable Cloud managed OAuth directly (unchanged behavior).
 * - On native Android/iOS: delegates to the registered native handler when available.
 */
export async function signInWithOAuthProvider(provider: OAuthProvider): Promise<OAuthResult> {
  // iOS must not fall back to a browser that cannot return its session to WKWebView.
  if (isNativeApp() && (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === "ios") {
    const { signInWithIOSOAuth } = await import("@/lib/ios-oauth");
    return signInWithIOSOAuth(provider);
  }
  if (parisConfigured()) {
    if (isNativeApp()) return { error: new Error("unsupported_native_redirect") };
    const { beginParis } = await import("./paris-login");
    return beginParis(provider);
  }
  if (isNativeApp() && nativeOAuthHandler) {
    const capPlatform = (window as unknown as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
    if (capPlatform === "android" || capPlatform === "ios") {
      return nativeOAuthHandler(provider, capPlatform);
    }
  }

  return lovable.auth.signInWithOAuth(provider, {
    redirect_uri: window.location.origin,
  });
}