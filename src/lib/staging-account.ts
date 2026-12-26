import { createClient, type User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { STAGING_ORIGIN, STAGING_SUPABASE_URL, type StagingProvider } from "./staging-oauth-policy";
import { isNativeApp } from "./platform";
import { rememberAppleProviderRefreshToken } from "./apple-provider-session";

const prefix = "mg-preprod-method";
const pending = prefix + ":pending";
const callback = STAGING_ORIGIN + "/calendrier";
type Attempt = { provider: StagingProvider; owner: string | null; started: number };

export function stagingAccountEnabled() {
  return (
    typeof window !== "undefined" &&
    window.location.origin === STAGING_ORIGIN &&
    import.meta.env["VITE_STAGING_OAUTH_ENABLED"] === "true" &&
    import.meta.env["VITE_SUPABASE_URL"] === STAGING_SUPABASE_URL &&
    String(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"]).startsWith("sb_publishable_")
  );
}

export function linked(user: User, provider: string) {
  return user.identities?.some((i) => i.provider === provider && i.user_id === user.id) === true;
}

function clearAttempt() {
  for (const key of Object.keys(sessionStorage)) {
    if (key === pending || (key.startsWith(prefix + "-") && key.endsWith("-code-verifier"))) {
      sessionStorage.removeItem(key);
    }
  }
}

// Only PKCE state survives the provider round trip. The isolated SDK client
// never overwrites the active user before we have verified the returned ID.
function isolatedClient() {
  const key = String(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"]);
  const memory = new Map<string, string>();
  const isVerifier = (k: string) => k.startsWith(prefix + "-") && k.endsWith("-code-verifier");
  return createClient(STAGING_SUPABASE_URL, key, {
    auth: {
      flowType: "pkce",
      storageKey: prefix,
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storage: {
        getItem: (k) => (isVerifier(k) ? sessionStorage.getItem(k) : (memory.get(k) ?? null)),
        setItem(k, v) {
          if (isVerifier(k)) sessionStorage.setItem(k, v);
          else memory.set(k, v);
        },
        removeItem(k) {
          if (isVerifier(k)) sessionStorage.removeItem(k);
          else memory.delete(k);
        },
      },
    },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (headers.get("Authorization") === "Bearer " + key) headers.delete("Authorization");
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export function checkDestination(raw: string, provider: StagingProvider, linking: boolean) {
  const url = new URL(raw);
  if (url.username || url.password || url.hash) throw Error("unsafe_destination");
  if (linking) {
    const endpoint =
      provider === "apple"
        ? "https://appleid.apple.com/auth/authorize"
        : "https://accounts.google.com/o/oauth2/v2/auth";
    if (
      url.origin + url.pathname !== endpoint ||
      url.searchParams.getAll("redirect_uri").length !== 1 ||
      url.searchParams.get("redirect_uri") !== STAGING_SUPABASE_URL + "/auth/v1/callback" ||
      !url.searchParams.get("state")
    )
      throw Error("unsafe_provider");
  } else {
    const p = url.searchParams;
    if (
      url.origin + url.pathname !== STAGING_SUPABASE_URL + "/auth/v1/authorize" ||
      p.get("provider") !== provider ||
      p.get("redirect_to") !== callback ||
      p.get("code_challenge_method")?.toLowerCase() !== "s256" ||
      !/^[\w-]{43}$/.test(p.get("code_challenge") ?? "") ||
      [...p.keys()].some(
        (k) =>
          ![
            "provider",
            "redirect_to",
            "code_challenge",
            "code_challenge_method",
            "skip_http_redirect",
          ].includes(k) || p.getAll(k).length !== 1,
      )
    )
      throw Error("unsafe_authorize");
    p.delete("skip_http_redirect");
  }
  return url.href;
}

export async function beginMethod(provider: StagingProvider, owner: string | null) {
  if (!stagingAccountEnabled() || isNativeApp() || !["google", "apple"].includes(provider))
    throw Error("disabled");
  clearAttempt();
  const client = isolatedClient();
  const auth = await supabase.auth.getSession();
  const current = auth.data.session;
  if (auth.error || (current?.user.id ?? null) !== owner) throw Error("session_changed");
  if (owner && current) {
    if (!current.expires_at || current.expires_at * 1000 < Date.now() + 60000)
      throw Error("expired");
    const verified = await client.auth.setSession({
      access_token: current.access_token,
      refresh_token: current.refresh_token,
    });
    const user = verified.data.user;
    if (verified.error || !user || user.id !== owner || linked(user, provider))
      throw Error("invalid_owner");
  }
  const credentials = { provider, options: { redirectTo: callback, skipBrowserRedirect: true } };
  const result = owner
    ? await client.auth.linkIdentity(credentials)
    : await client.auth.signInWithOAuth(credentials);
  if (result.error || !result.data.url) throw Error("unavailable");
  const destination = checkDestination(result.data.url, provider, !!owner);
  sessionStorage.setItem(pending, JSON.stringify({ provider, owner, started: Date.now() }));
  window.location.assign(destination);
}

export function verifyMethod(user: User, attempt: Attempt, currentId: string | null) {
  if (
    currentId !== attempt.owner ||
    (attempt.owner !== null && user.id !== attempt.owner) ||
    !linked(user, attempt.provider)
  )
    throw Error("identity_mismatch");
}

export async function finishMethod() {
  if (!stagingAccountEnabled() || isNativeApp() || window.location.pathname !== "/calendrier")
    return;
  const url = new URL(window.location.href);
  const p = url.searchParams;
  if (!p.has("code") && !p.has("error") && !new URLSearchParams(url.hash.slice(1)).has("error"))
    return;
  const saved = sessionStorage.getItem(pending);
  if (!saved) return;
  sessionStorage.removeItem(pending);
  let attempt: Attempt | undefined;
  try {
    const parsed: Attempt | null = JSON.parse(saved);
    if (
      !parsed ||
      (parsed.owner !== null && (typeof parsed.owner !== "string" || !parsed.owner.trim()))
    )
      return "login-failed";
    attempt = parsed;
    const code = p.get("code") ?? "";
    if (
      !["apple", "google"].includes(attempt.provider) ||
      !Number.isFinite(attempt.started) ||
      Date.now() - attempt.started > 600000 ||
      Date.now() < attempt.started ||
      p.has("error") ||
      url.hash ||
      p.getAll("code").length !== 1 ||
      !/^[\w.~-]{1,2048}$/.test(code)
    )
      throw Error("invalid_return");
    const client = isolatedClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session || !data.user) throw Error("invalid_exchange");
    // Until handoff, the exchange belongs only to the isolated client.
    // Always retire it for links and for logins rejected before handoff.
    let accepted = false;
    try {
      const original = await supabase.auth.getSession();
      if (original.error) throw Error("missing_session");
      verifyMethod(data.user, attempt, original.data.session?.user.id ?? null);
      accepted = true;
    } catch {
      // Keep any session that was opened in another tab.
    }
    if (attempt.owner !== null || !accepted) {
      const closed = await client.auth.signOut({ scope: "local" }).catch(() => null);
      if (!closed || closed.error) return attempt.owner ? "cleanup-failed" : "login-failed";
    }
    if (!accepted) return attempt.owner ? "link-failed" : "login-failed";
    if (!attempt.owner) {
      const installed = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (installed.error || installed.data.user?.id !== data.user.id)
        throw Error("install_failed");
    }
    const verified = await supabase.auth.getUser();
    if (
      verified.error ||
      verified.data.user?.id !== data.user.id ||
      !linked(verified.data.user, attempt.provider)
    )
      throw Error("not_confirmed");
    if (attempt.provider === "apple" && data.session.provider_refresh_token)
      rememberAppleProviderRefreshToken(data.user.id, data.session.provider_refresh_token);
    return attempt.owner ? "linked" : "signed-in";
  } catch {
    return attempt?.owner ? "link-failed" : "login-failed";
  } finally {
    clearAttempt();
  }
}
