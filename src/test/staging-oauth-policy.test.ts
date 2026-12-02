import { describe, expect, it } from "vitest";
import { STAGING_ORIGIN, STAGING_SUPABASE_URL, STAGING_CALLBACK, isStagingOrigin, validateStagingAuthorizeUrl, readStagingOAuthCode } from "@/lib/staging-oauth-policy";

function authorize(provider = "apple") {
  const url = new URL(STAGING_SUPABASE_URL + "/auth/v1/authorize");
  url.search = new URLSearchParams({ provider, redirect_to: STAGING_CALLBACK, code_challenge: "a".repeat(43), code_challenge_method: "s256" }).toString();
  return url;
}

describe("isolated staging OAuth policy", () => {
  it("accepts only the exact staging origin", () => {
    expect(isStagingOrigin(STAGING_ORIGIN)).toBe(true);
    for (const origin of ["https://mesgaranties.com", STAGING_ORIGIN + ".evil.example", STAGING_ORIGIN + "/auth", STAGING_ORIGIN.replace("https:", "http:")]) {
      expect(isStagingOrigin(origin)).toBe(false);
    }
  });
  it("accepts Apple and Google with PKCE S256", () => {
    expect(() => validateStagingAuthorizeUrl(authorize("apple").href, "apple")).not.toThrow();
    expect(() => validateStagingAuthorizeUrl(authorize("google").href, "google")).not.toThrow();
  });
  it("uses the provider redirect instead of an SDK JSON response in the native browser", () => {
    const url = authorize("google");
    url.searchParams.set("skip_http_redirect", "true");
    expect(validateStagingAuthorizeUrl(url.href, "google")).toBe(authorize("google").href);
  });
  const mutations: [string, (url: URL) => void][] = [
    ["foreign host", u => { u.hostname = "example.org"; }],
    ["HTTP", u => { u.protocol = "http:"; }],
    ["wrong path", u => { u.pathname = "/auth/v1/token"; }],
    ["foreign callback", u => u.searchParams.set("redirect_to", "evil://oauth-callback")],
    ["duplicate provider", u => u.searchParams.append("provider", "google")],
    ["PKCE downgrade", u => u.searchParams.set("code_challenge_method", "plain")],
    ["missing challenge", u => u.searchParams.delete("code_challenge")],
    ["bad challenge", u => u.searchParams.set("code_challenge", "abc")],
    ["unexpected parameter", u => u.searchParams.set("extra", "1")],
    ["invalid SDK redirect flag", u => u.searchParams.set("skip_http_redirect", "false")],
    ["duplicate SDK redirect flag", u => {
      u.searchParams.append("skip_http_redirect", "true");
      u.searchParams.append("skip_http_redirect", "true");
    }],
    ["URL user info", u => { u.username = "test"; }],
    ["fragment", u => { u.hash = "test"; }],
  ];
  it.each(mutations)("rejects %s", (_name, mutate) => {
    const url = authorize(); mutate(url);
    expect(() => validateStagingAuthorizeUrl(url.href, "apple")).toThrow();
  });
  it("rejects a provider mismatch", () => {
    expect(() => validateStagingAuthorizeUrl(authorize("google").href, "apple")).toThrow();
  });
  it("accepts an authorization code only", () => {
    expect(readStagingOAuthCode(STAGING_CALLBACK + "?code=abc-123")).toBe("abc-123");
  });
  it.each([
    "https://example.org/oauth-callback?code=123",
    "com.mesgaranties.app://evil?code=123",
    STAGING_CALLBACK + "#access_token=123",
    STAGING_CALLBACK + "?code=123&code=456",
    STAGING_CALLBACK + "?code=",
    STAGING_CALLBACK + "?error=access_denied",
    STAGING_CALLBACK + "?code=123&access_token=456",
    STAGING_CALLBACK + "/other?code=123",
    STAGING_CALLBACK + "?code=123#fragment",
  ])("rejects invalid callback %s", url => {
    expect(() => readStagingOAuthCode(url)).toThrow();
  });
});
