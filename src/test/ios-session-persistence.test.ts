import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

it("persists the received session with the existing client across an app reload", async () => {
  localStorage.clear();
  vi.stubEnv("VITE_SUPABASE_URL", "https://auth.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_fixture");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "persisted-user", aud: "authenticated", email: "fixture@example.test" }), {
    status: 200, headers: { "Content-Type": "application/json" },
  })));
  const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const access = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: "persisted-user", exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`;
  const { supabase: firstClient } = await import("@/integrations/supabase/client");
  const established = await firstClient.auth.setSession({ access_token: access, refresh_token: "fixture-refresh" });
  expect(established.error).toBeNull();
  expect(established.data.session?.user.id).toBe("persisted-user");
  firstClient.auth.stopAutoRefresh();
  vi.resetModules();
  const { supabase: reopenedClient } = await import("@/integrations/supabase/client");
  const restored = await reopenedClient.auth.getSession();
  expect(restored.error).toBeNull();
  expect(restored.data.session?.user.id).toBe("persisted-user");
  expect(restored.data.session?.refresh_token).toBe("fixture-refresh");
  reopenedClient.auth.stopAutoRefresh();
});