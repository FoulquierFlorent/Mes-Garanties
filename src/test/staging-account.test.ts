import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import {
  checkDestination,
  linked,
  stagingAccountEnabled,
  verifyMethod,
} from "@/lib/staging-account";
import { STAGING_ORIGIN, STAGING_SUPABASE_URL } from "@/lib/staging-oauth-policy";

const owner = "demo-one";
const user = {
  id: owner,
  identities: ["email", "apple", "google"].map((provider) => ({ user_id: owner, provider })),
} as User;
const destination = STAGING_SUPABASE_URL + "/auth/v1/callback";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("Association de méthodes en préproduction", () => {
  it("exige le domaine de test, son serveur et une activation explicite", () => {
    vi.stubEnv("VITE_STAGING_OAUTH_ENABLED", "true");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fictitious");
    vi.stubEnv("VITE_SUPABASE_URL", STAGING_SUPABASE_URL);
    vi.stubGlobal("window", { location: { origin: "https://mesgaranties.com" } });
    expect(stagingAccountEnabled()).toBe(false);
    vi.stubGlobal("window", { location: { origin: STAGING_ORIGIN } });
    expect(stagingAccountEnabled()).toBe(true);
    vi.stubEnv("VITE_SUPABASE_URL", "https://other.invalid");
    expect(stagingAccountEnabled()).toBe(false);
  });
  it.each(["apple", "google"] as const)(
    "exige le propriétaire initial et une identité %s vérifiée",
    (provider) => {
      const attempt = { owner, provider, started: Date.now() };
      expect(linked(user, "email")).toBe(true);
      expect(() => verifyMethod(user, attempt, owner)).not.toThrow();
      expect(() => verifyMethod(user, attempt, "other")).toThrow();
      expect(() => verifyMethod(user, attempt, null)).toThrow();
      expect(() => verifyMethod({ ...user, id: "other" }, attempt, owner)).toThrow();
      expect(() => verifyMethod({ ...user, identities: [] }, attempt, owner)).toThrow();
      expect(() =>
        verifyMethod(
          {
            ...user,
            identities: [{ provider, user_id: "other" }] as NonNullable<User["identities"]>,
          },
          attempt,
          owner,
        ),
      ).toThrow();
      expect(() => verifyMethod(user, { ...attempt, owner: null }, null)).not.toThrow();
    },
  );
  it.each([
    ["apple", "https://appleid.apple.com/auth/authorize"],
    ["google", "https://accounts.google.com/o/oauth2/v2/auth"],
  ] as const)("valide la destination %s", (provider, endpoint) => {
    const url = endpoint + "?state=test&redirect_uri=" + encodeURIComponent(destination);
    expect(checkDestination(url, provider, true)).toBe(url);
    for (const bad of [
      url.replace(".com", ".com.invalid"),
      url.replace("supabase.co", "other.invalid"),
      url + "&redirect_uri=bad",
      url + "#bad",
      url.replace("state=", "x="),
    ])
      expect(() => checkDestination(bad, provider, true)).toThrow();
  });
  it("refuse un retour de connexion vers un autre site", () => {
    const p = new URLSearchParams({
      provider: "google",
      redirect_to: STAGING_ORIGIN + "/calendrier",
      code_challenge: "a".repeat(43),
      code_challenge_method: "s256",
      skip_http_redirect: "true",
    });
    const authorize = () =>
      checkDestination(STAGING_SUPABASE_URL + "/auth/v1/authorize?" + p, "google", false);
    expect(authorize()).not.toContain("skip_http_redirect");
    p.set("redirect_to", "https://mesgaranties.com/calendrier");
    expect(authorize).toThrow();
  });
});
