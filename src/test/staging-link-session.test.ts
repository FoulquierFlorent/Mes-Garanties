import { afterEach, expect, it, vi } from "vitest";
import { STAGING_ORIGIN, STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";
import { finishMethod } from "@/lib/staging-account";

const clients = vi.hoisted(() => ({
  main: { getSession: vi.fn(), getUser: vi.fn(), setSession: vi.fn(), signOut: vi.fn() },
  isolated: { exchangeCodeForSession: vi.fn(), signOut: vi.fn() },
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: clients.isolated }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: clients.main } }));
vi.mock("@/lib/platform", () => ({ isNativeApp: () => false }));

const pending = "mg-preprod-method:pending";
function prepare(provider: string, owner: string | null = "one") {
  vi.stubEnv("VITE_STAGING_OAUTH_ENABLED", "true");
  vi.stubEnv("VITE_SUPABASE_URL", STAGING_SUPABASE_URL);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fake");
  vi.stubGlobal("window", { location: new URL(STAGING_ORIGIN + "/calendrier?code=fake") });
  sessionStorage.setItem(pending, JSON.stringify({ provider, owner, started: Date.now() }));
  const user = { id: "one", identities: [{ provider, user_id: "one" }] };
  const session = { user, access_token: "fake", refresh_token: "fake" };
  clients.isolated.exchangeCodeForSession.mockResolvedValue({ data: { user, session } });
  clients.isolated.signOut.mockResolvedValue({ error: null });
  clients.main.getSession.mockResolvedValue({ data: { session: owner ? session : null } });
  clients.main.getUser.mockResolvedValue({ data: { user } });
  clients.main.setSession.mockResolvedValue({ data: { user } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  sessionStorage.removeItem(pending);
});
it.each(["apple", "google"])("retires only the temporary %s session", async (provider) => {
  prepare(provider);
  expect(await finishMethod()).toBe("linked");
  expect(clients.isolated.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  expect(clients.main.signOut).not.toHaveBeenCalled();
  expect(clients.main.setSession).not.toHaveBeenCalled();
  expect(await finishMethod()).toBeUndefined();
});
it("keeps the session used to log in", async () => {
  prepare("google", null);
  expect(await finishMethod()).toBe("signed-in");
  expect(clients.isolated.signOut).not.toHaveBeenCalled();
  expect(clients.main.setSession).toHaveBeenCalledOnce();
});
it("closes the exchange even if the primary account changed", async () => {
  prepare("apple", "other");
  expect(await finishMethod()).toBe("link-failed");
  expect(clients.isolated.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(clients.main.signOut).not.toHaveBeenCalled();
});
it("reports an unconfirmed logout without signing out other sessions", async () => {
  prepare("apple");
  clients.isolated.signOut.mockRejectedValue(new Error("offline"));
  expect(await finishMethod()).toBe("cleanup-failed");
  expect(clients.main.signOut).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(pending)).toBeNull();
});
it.each(["apple", "google"])(
  "retires an unused %s login if another tab signed in",
  async (provider) => {
    prepare(provider, null);
    clients.main.getSession.mockResolvedValue({ data: { session: { user: { id: "other" } } } });
    expect(await finishMethod()).toBe("login-failed");
    expect(clients.isolated.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(clients.main.signOut).not.toHaveBeenCalled();
    expect(clients.main.setSession).not.toHaveBeenCalled();
  },
);
it.each(["{", "null", '{"provider":"google","started":1}'])(
  "recovers from invalid pending data %s",
  async (raw) => {
    prepare("google", null);
    sessionStorage.setItem(pending, raw);
    sessionStorage.setItem("mg-preprod-method-login-code-verifier", "fake");
    expect(await finishMethod()).toBe("login-failed");
    expect(clients.isolated.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("mg-preprod-method-login-code-verifier")).toBeNull();
  },
);
