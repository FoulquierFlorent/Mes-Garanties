import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(), available: vi.fn(() => true),
  setSession: vi.fn(async (_tokens: { access_token: string; refresh_token: string }) => ({ data: { session: { user: { id: "user" } } }, error: null })),
}));
vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({ authenticate: mocks.authenticate }), Capacitor: { isPluginAvailable: mocks.available } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { setSession: mocks.setSession } } }));
import { IOS_OAUTH_CALLBACK, readIOSOAuthResponse, signInWithIOSOAuth } from "@/lib/ios-oauth";

const state = "a".repeat(64);
function response(expectedState: string) {
  return `${IOS_OAUTH_CALLBACK}#${new URLSearchParams({ state: expectedState, access_token: "fixture-access", refresh_token: "fixture-refresh" })}`;
}
beforeEach(() => {
  vi.stubGlobal("location", new URL("https://mesgaranties.com/auth"));
  mocks.available.mockReturnValue(true);
  mocks.authenticate.mockImplementation(async ({ url }: { url: string }) => {
    const request = new URL(url);
    return { url: response(request.searchParams.get("state") ?? "") };
  });
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe("iOS system authentication", () => {
  it.each(["apple", "google", "lovable"] as const)("establishes the native session before reporting success for %s", async (provider) => {
    expect(await signInWithIOSOAuth(provider)).toEqual({ redirected: false });
    const options = mocks.authenticate.mock.calls[0]?.[0] as { url: string } | undefined;
    if (!options) throw new Error("Missing authentication request");
    const url = new URL(options.url);
    expect(url.origin).toBe("https://mesgaranties.com");
    expect(url.pathname).toBe("/~oauth/initiate");
    expect(url.searchParams.get("provider")).toBe(provider);
    expect(url.searchParams.get("redirect_uri")).toBe("https://mesgaranties.com/native-oauth-callback.html");
    expect(url.searchParams.get("state")).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.setSession).toHaveBeenCalledWith({ access_token: "fixture-access", refresh_token: "fixture-refresh" });
  });
  it("cancels without establishing a session and allows a new attempt", async () => {
    mocks.authenticate.mockResolvedValueOnce({ cancelled: true });
    expect(await signInWithIOSOAuth("apple")).toEqual({ cancelled: true });
    expect(mocks.setSession).not.toHaveBeenCalled();
    expect(await signInWithIOSOAuth("apple")).toEqual({ redirected: false });
  });
  it("does not fall back to the broken browser on an old iOS build", async () => {
    mocks.available.mockReturnValue(false);
    const result = await signInWithIOSOAuth("apple");
    expect(result.error).toEqual(new Error("ios_update_required"));
    expect(mocks.authenticate).not.toHaveBeenCalled();
  });
  it("rejects an unsolicited or replayed response before setting any session", async () => {
    mocks.authenticate.mockResolvedValue({ url: response(state) });
    expect((await signInWithIOSOAuth("apple")).error).toEqual(new Error("ios_oauth_failed"));
    expect(mocks.setSession).not.toHaveBeenCalled();
  });
  it("sanitizes system errors and permits retry", async () => {
    mocks.authenticate.mockRejectedValueOnce(new Error("provider-private-details"));
    expect((await signInWithIOSOAuth("apple")).error).toEqual(new Error("ios_oauth_failed"));
    expect(await signInWithIOSOAuth("apple")).toEqual({ redirected: false });
  });
  it("rejects concurrent authentication attempts", async () => {
    let finish: ((value: { cancelled: boolean }) => void) | undefined;
    mocks.authenticate.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = signInWithIOSOAuth("apple");
    expect((await signInWithIOSOAuth("google")).error).toEqual(new Error("oauth_busy"));
    if (!finish) throw new Error("No pending session");
    finish({ cancelled: true });
    await pending;
  });
});

describe("callback validation", () => {
  it("requires the fixed destination and both credentials", () => {
    expect(readIOSOAuthResponse(response(state), state)).toEqual({ access_token: "fixture-access", refresh_token: "fixture-refresh" });
    expect(() => readIOSOAuthResponse(response(state).replace("oauth-callback", "other"), state)).toThrow("invalid_callback");
    expect(() => readIOSOAuthResponse(response(state).replace("com.mesgaranties.app:", "https:"), state)).toThrow("invalid_callback");
    expect(() => readIOSOAuthResponse(`${IOS_OAUTH_CALLBACK}?redirect=evil#state=${state}`, state)).toThrow("invalid_callback");
    expect(() => readIOSOAuthResponse(`${IOS_OAUTH_CALLBACK}#state=${state}`, state)).toThrow("missing_tokens");
  });
  it("rejects duplicate states, mismatched states and provider errors", () => {
    expect(() => readIOSOAuthResponse(response(state), "b".repeat(64))).toThrow("invalid_state");
    expect(() => readIOSOAuthResponse(`${response(state)}&state=${state}`, state)).toThrow("invalid_state");
    expect(() => readIOSOAuthResponse(`${response(state)}&error=access_denied`, state)).toThrow("provider_error");
  });
});