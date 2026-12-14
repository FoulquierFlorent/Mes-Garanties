/** @vitest-environment-options {"url":"https://mesgaranties.com/auth"} */
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { parisBridge } from "@/lib/paris-auth.server";
import { PARIS, IOS_RETURN, IOS_CALLBACK, INITIATE, NATIVE_RELAY } from "@/lib/paris-auth";
import { onlyNativeCode, beginParis, finishParisWeb } from "@/lib/paris-login";
import { signInWithIOSOAuth } from "@/lib/ios-oauth";
const mock = vi.hoisted(() => ({ authenticate: vi.fn(), setSession: vi.fn(), signOut: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  registerPlugin: () => ({ authenticate: mock.authenticate }),
  Capacitor: { isPluginAvailable: () => true },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { setSession: mock.setSession, signOut: mock.signOut } },
}));
const config = { MG_PARIS_AUTH: "true", SUPABASE_URL: PARIS };
const host = "https://mesgaranties.com";
const key = "sb_publishable_fictif_pour_tests_uniquement";
const fake = "00000000-0000-4000-8000-000000000001";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = () =>
  [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: fake, exp: Math.floor(Date.now() / 1000) + 3600 }),
    encode("fictif"),
  ].join(".");
const person = (p: string, id = fake) => ({
  id,
  app_metadata: { provider: "email" },
  identities: [{ provider: p, user_id: id }],
  aud: "authenticated",
});
let mode: string,
  challenge: string,
  provider: string,
  seen: string[],
  launched: string,
  sent: boolean;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubEnv("VITE_MG_PARIS_AUTH", "true");
  vi.stubEnv("VITE_SUPABASE_URL", PARIS);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", key);
  localStorage.clear();
  sessionStorage.clear();
  mode = "normal";
  challenge = "";
  provider = "";
  seen = [];
  launched = "";
  sent = false;
  mock.setSession.mockImplementation(async () => ({
    data: { session: { user: { id: mode === "badSession" ? "bad" : fake } } },
    error: null,
  }));
  mock.authenticate.mockImplementation(async ({ url }: { url: string }) => {
    if (mode === "cancel") return { cancelled: true };
    const request = new URL(url);
    expect(request.pathname).toBe(INITIATE);
    expect(request.searchParams.size).toBe(3);
    const start = parisBridge(new Request(url), config)!;
    const dest = new URL(start.headers.get("location")!);
    expect(dest.origin).toBe(PARIS);
    expect(dest.pathname).toBe("/auth/v1/authorize");
    challenge = dest.searchParams.get("code_challenge")!;
    provider = dest.searchParams.get("provider")!;
    expect(dest.searchParams.get("redirect_to")).toBe(request.origin + IOS_RETURN);
    const set = start.headers.get("set-cookie")!;
    expect(set).toContain("Secure; HttpOnly; SameSite=Lax");
    const back = parisBridge(
      new Request(request.origin + IOS_RETURN + "?code=exemple-seulement", {
        headers: { cookie: set.split(";")[0]! },
      }),
      config,
    )!;
    expect(back.headers.get("set-cookie")).toContain("Max-Age=0");
    const ret = back.headers.get("location")!;
    return { url: mode === "tamper" ? ret + "&access_token=invalid" : ret };
  });
  vi.stubGlobal("fetch", async (req: Request, opts: RequestInit) => {
    const u = new URL(req.url);
    const path = u.pathname + u.search;
    seen.push(path);
    if (
      u.origin !== PARIS ||
      req.headers.get("apikey") !== key ||
      opts.credentials !== "omit" ||
      opts.cache !== "no-store" ||
      opts.redirect !== "error"
    )
      throw Error("interdit");
    if (path === "/auth/v1/token?grant_type=pkce") {
      const body = await req.json();
      sent =
        body.auth_code === "exemple-seulement" &&
        createHash("sha256").update(body.code_verifier).digest("base64url") === challenge;
      if (!sent || mode === "rejected")
        return Response.json({ message: "refus simulé" }, { status: 400 });
      return Response.json({
        access_token: jwt(),
        refresh_token: "fictif",
        expires_in: 3600,
        token_type: "bearer",
        user: person(provider),
      });
    }
    if (path === "/auth/v1/user")
      return Response.json(
        person(mode === "provider" ? "email" : provider, mode === "id" ? "autre" : fake),
      );
    if (path === "/auth/v1/logout?scope=local")
      return mode === "logout"
        ? Response.json({ message: "échec simulé" }, { status: 400 })
        : new Response(null, { status: 204 });
    throw Error("hors périmètre");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  sessionStorage.clear();
});
for (const origin of [host, "https://www.mesgaranties.com"]) {
  it.each(["apple", "lovable", "google"] as const)(
    "build 8 " + origin + " %s, including dual identities",
    async (p) => {
      vi.stubGlobal("location", new URL(origin + "/auth"));
      expect(await signInWithIOSOAuth(p)).toEqual({ redirected: false });
      expect(provider).toBe(p === "lovable" ? "custom:lovable" : p);
      expect(sent).toBe(true);
      expect(seen).toEqual(["/auth/v1/token?grant_type=pkce", "/auth/v1/user"]);
      expect(mock.setSession).toHaveBeenCalledOnce();
      expect(sessionStorage.length).toBe(0);
    },
  );
}
it.each(["id", "provider", "rejected", "tamper", "cancel", "badSession"])(
  "fails closed on %s",
  async (problem) => {
    mode = problem;
    const r = await signInWithIOSOAuth("lovable");
    if (mode === "cancel") expect(r.cancelled).toBe(true);
    else expect(r.error).toBeTruthy();
    if (mode === "badSession") expect(mock.signOut).toHaveBeenCalledOnce();
    else expect(mock.setSession).not.toHaveBeenCalled();
    if (["id", "provider"].includes(mode)) expect(seen.at(-1)).toBe("/auth/v1/logout?scope=local");
  },
);
it("rotates the PKCE value", async () => {
  await signInWithIOSOAuth("lovable");
  const first = challenge;
  await signInWithIOSOAuth("lovable");
  expect(first).toHaveLength(43);
  expect(first).not.toBe(challenge);
});
it("never falls through to the old provider when Paris is off", async () => {
  vi.stubEnv("VITE_MG_PARIS_AUTH", "false");
  expect((await signInWithIOSOAuth("apple")).error).toBeTruthy();
  expect(mock.authenticate).not.toHaveBeenCalled();
});
const state = "a".repeat(64);
const startUrl =
  host +
  INITIATE +
  "?" +
  new URLSearchParams({ provider: "lovable", state, redirect_uri: host + NATIVE_RELAY });
it.each([
  startUrl + "&state=" + state,
  startUrl.replace("lovable", "unknown"),
  startUrl.replace(state, "bad"),
  startUrl.replace("native-oauth", "other"),
  startUrl.replace(host, "https://evil.test"),
])("refuses bad start %s", (input) => {
  expect(parisBridge(new Request(input), config)!.status).toBeGreaterThanOrEqual(400);
});
it("rejects cross-project runtime configuration or a missing cookie", () => {
  expect(
    parisBridge(new Request(startUrl), { ...config, SUPABASE_URL: "https://other.invalid" })!
      .status,
  ).toBe(404);
  expect(parisBridge(new Request(host + IOS_RETURN + "?code=example"), config)!.status).toBe(400);
});
it.each([
  "state=bad&code=x",
  "state=" + state + "&code=ok&code=x",
  "state=" + state + "&access_token=a&refresh_token=b",
  "state=" + state + "&code=x&error=bad",
])("refuses ambiguous returns %s", (hash) => {
  expect(() => onlyNativeCode(IOS_CALLBACK + "#" + hash, state)).toThrow();
});
it("signs in on the web with a tab-specific verifier, then clears it and refuses replay", async () => {
  const loc = {
    origin: host,
    href: host + "/auth",
    assign: (s: string) => {
      launched = s;
    },
  };
  vi.stubGlobal("location", loc);
  expect(await beginParis("lovable")).toEqual({ redirected: true });
  const u = new URL(launched);
  challenge = u.searchParams.get("code_challenge")!;
  provider = u.searchParams.get("provider")!;
  expect(u.searchParams.get("redirect_to")).toBe(host + "/auth");
  loc.href = host + "/auth?code=exemple-seulement";
  expect(await finishParisWeb()).toEqual({ redirected: false });
  expect(sessionStorage.length).toBe(0);
  expect((await finishParisWeb()).error).toBeTruthy();
  expect(mock.setSession).toHaveBeenCalledOnce();
});
