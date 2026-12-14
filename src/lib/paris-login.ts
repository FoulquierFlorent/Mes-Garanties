import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { rememberAppleProviderRefreshToken } from "./apple-provider-session";
import type { OAuthProvider, OAuthResult } from "./mobile-auth";
import {
  INITIATE,
  IOS_CALLBACK,
  IOS_RETURN,
  NATIVE_RELAY,
  PARIS,
  parisEnabled,
  providerName,
  stateFromChallenge,
  validCode,
} from "./paris-auth";

const webSlot = "mg-paris-login-v1";
const timeout = 300_000;
type Attempt = { provider: OAuthProvider; flowId: string; expires: number };
type Authenticate = (options: { url: string }) => Promise<{ url?: string; cancelled?: boolean }>;
const failure = () => ({ error: new Error("paris_oauth_failed") });

function clearWebAttempt() {
  for (const k of Object.keys(sessionStorage)) {
    if (k === webSlot || k.startsWith(webSlot + "-")) sessionStorage.removeItem(k);
  }
}

// On iOS the verifier stays in memory. A browser redirect reloads the page,
// so only the PKCE verifier and pending attempt survive in that tab.
function temporaryClient(web: boolean) {
  const key = String(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"]);
  const memory = new Map<string, string>();
  const isVerifier = (k: string) => k.startsWith(webSlot + "-") && k.endsWith("-code-verifier");
  return createClient(PARIS, key, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: false,
      persistSession: web,
      autoRefreshToken: false,
      storageKey: web ? webSlot + "-auth" : crypto.randomUUID(),
      ...(web && {
        storage: {
          getItem: (k: string) =>
            isVerifier(k) ? sessionStorage.getItem(k) : (memory.get(k) ?? null),
          setItem: (k: string, value: string) => {
            if (isVerifier(k)) sessionStorage.setItem(k, value);
            else memory.set(k, value);
          },
          removeItem: (k: string) => {
            if (isVerifier(k)) sessionStorage.removeItem(k);
            else memory.delete(k);
          },
        },
      }),
    },
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        const u = new URL(req.url);
        if (
          u.origin !== PARIS ||
          ![
            "POST /auth/v1/token?grant_type=pkce",
            "GET /auth/v1/user",
            "POST /auth/v1/logout?scope=local",
          ].includes(req.method + " " + u.pathname + u.search)
        )
          throw Error("unexpected_request");
        if (req.headers.get("Authorization") === "Bearer " + key)
          req.headers.delete("Authorization");
        req.headers.set("apikey", key);
        return fetch(req, {
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(15000),
        });
      },
    },
  });
}
type Client = ReturnType<typeof temporaryClient>;

async function install(temp: Client, code: string, a: Attempt): Promise<OAuthResult> {
  const expected = providerName(a.provider);
  const current = () =>
    parisEnabled(window.location.origin) &&
    Number.isSafeInteger(a.expires) &&
    a.expires > Date.now() &&
    a.expires <= Date.now() + timeout;
  if (!current() || !validCode(code) || !a.flowId) return failure();
  const grant = await temp.auth.exchangeCodeForSession(code, { flowId: a.flowId });
  const session = grant.data.session;
  if (grant.error || !session) return failure();
  let installed = false;
  try {
    const verified = await temp.auth.getUser(session.access_token);
    const user = verified.data.user;
    // A linked account can still have 'email' as its primary provider.
    if (
      verified.error ||
      !user?.id ||
      user.id !== grant.data.user?.id ||
      user.id !== session.user.id ||
      !user.identities?.some((i) => i.provider === expected && i.user_id === user.id) ||
      !current()
    )
      return failure();
    const result = await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (result.error || result.data.session?.user.id !== user.id) {
      if (result.data.session) await supabase.auth.signOut({ scope: "local" });
      return failure();
    }
    installed = true;
    if (a.provider === "apple")
      rememberAppleProviderRefreshToken(user.id, session.provider_refresh_token ?? undefined);
    return { redirected: false };
  } finally {
    if (!installed) await temp.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}

export function onlyNativeCode(raw: string, state: string) {
  const prefix = IOS_CALLBACK + "#";
  if (!raw.startsWith(prefix)) throw Error("bad_callback");
  const p = new URLSearchParams(raw.slice(prefix.length));
  const code = p.get("code") ?? "";
  if (p.size !== 2 || p.get("state") !== state || !validCode(code)) throw Error("bad_response");
  return code;
}

export async function beginParis(
  provider: OAuthProvider,
  authenticate?: Authenticate,
): Promise<OAuthResult> {
  const origin = window.location.origin;
  if (!parisEnabled(origin)) return failure();
  let temporary: Client | undefined;
  try {
    if (!authenticate) clearWebAttempt();
    temporary = temporaryClient(!authenticate);
    const redirectTo = origin + (authenticate ? IOS_RETURN : "/auth");
    const start = await temporary.auth.signInWithOAuth({
      provider: providerName(provider),
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (start.error || !start.data.url || !start.data.flowId) return failure();
    const url = new URL(start.data.url);
    const q = url.searchParams;
    if (
      url.origin !== PARIS ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname !== "/auth/v1/authorize" ||
      q.size !== 4 ||
      q.get("provider") !== providerName(provider) ||
      q.get("redirect_to") !== redirectTo ||
      q.get("code_challenge_method")?.toLowerCase() !== "s256"
    )
      return failure();
    const state = stateFromChallenge(q.get("code_challenge") ?? "");
    const attempt = { provider, flowId: start.data.flowId, expires: Date.now() + timeout };
    if (!authenticate) {
      sessionStorage.setItem(webSlot, JSON.stringify(attempt));
      window.location.assign(url.href);
      return { redirected: true };
    }
    const params = new URLSearchParams({ provider, state, redirect_uri: origin + NATIVE_RELAY });
    const result = await authenticate({ url: origin + INITIATE + "?" + params });
    if (result.cancelled) return { cancelled: true };
    return await install(temporary, onlyNativeCode(result.url ?? "", state), attempt);
  } catch {
    return failure();
  } finally {
    await temporary?.auth.dispose().catch(() => undefined);
  }
}

export async function finishParisWeb(): Promise<OAuthResult> {
  const url = new URL(window.location.href);
  if (!parisEnabled(url.origin) || url.pathname !== "/auth" || !url.searchParams.has("code"))
    return failure();
  window.history.replaceState(null, "", "/auth");
  let temp: Client | undefined;
  try {
    const entry = sessionStorage.getItem(webSlot);
    sessionStorage.removeItem(webSlot);
    if (!entry || url.hash || url.searchParams.size !== 1) return failure();
    const attempt: Attempt = JSON.parse(entry);
    temp = temporaryClient(true);
    return await install(temp, url.searchParams.get("code") ?? "", attempt);
  } catch {
    return failure();
  } finally {
    await temp?.auth.dispose().catch(() => undefined);
    clearWebAttempt();
  }
}
