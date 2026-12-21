// @vitest-environment node
import { it, expect, vi, afterEach, beforeEach } from "vitest";
import { canTestPush, allowsTestCron } from "@/lib/push-policy.server";
import { dueUsers } from "@/lib/push-due";
import { configured, pushRequest, sendPush } from "@/lib/push-provider.server";
import { generateKeyPair, exportPKCS8 } from "jose";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const today = "2026-03-10";
const allowed = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.stubEnv("MG_PUSH_MODE", "preproduction");
  vi.stubEnv("SUPABASE_URL", "https://suavbysbjsrfjwwolrnt.supabase.co");
  vi.stubEnv("MG_PUSH_TEST_USER_IDS", allowed);
  vi.stubEnv("MG_PUSH_TEST_CRON_ENABLED", "false");
});
it("n'autorise que le projet dédié et le compte de recette explicitement indiqué", () => {
  vi.stubEnv("MG_PUSH_ENABLED", "true");
  expect(canTestPush(allowed)).toBe(true);
  expect(canTestPush("22222222-2222-4222-8222-222222222222")).toBe(false);
  expect(allowsTestCron()).toBe(false);
  vi.stubEnv("MG_PUSH_TEST_CRON_ENABLED", "true");
  expect(allowsTestCron()).toBe(true);
  vi.stubEnv("SUPABASE_URL", "https://another.supabase.co");
  expect(canTestPush(allowed)).toBe(false);
  expect(allowsTestCron()).toBe(false);
});
it("refuse une liste vide, un mode production et une liste mal formée", () => {
  vi.stubEnv("MG_PUSH_ENABLED", "true");
  for (const list of ["", allowed + ",*", "*"]) {
    vi.stubEnv("MG_PUSH_TEST_USER_IDS", list);
    expect(canTestPush(allowed)).toBe(false);
  }
  vi.stubEnv("MG_PUSH_TEST_USER_IDS", allowed);
  vi.stubEnv("MG_PUSH_MODE", "production");
  expect(canTestPush(allowed)).toBe(false);
});
const item = {
  purchase_date: "2025-04-10",
  warranty_months: 12,
  alerts: ["1m"],
  user_id: "me",
  household_id: null,
};
it("réserve le rappel privé au titulaire et le rappel partagé aux membres actuels", () => {
  expect([
    ...dueUsers(
      [item, { ...item, household_id: "h", user_id: "ancien" }, item],
      [
        { household_id: "h", user_id: "membre" },
        { household_id: "other", user_id: "non" },
      ],
      today,
    ),
  ]).toEqual(["me", "membre"]);
});
it("respecte les alertes coupées, les dates de début et le délai", () => {
  expect(
    dueUsers(
      [
        { ...item, alerts: [] },
        { ...item, alerts: ["1w"] },
        { ...item, warranty_details: { base: { start_date: "2026-05-01" } } },
      ],
      [],
      today,
    ).size,
  ).toBe(0);
});
it("aucune requête si la configuration est désactivée", async () => {
  vi.stubEnv("MG_PUSH_ENABLED", "false");
  const f = vi.fn();
  vi.stubGlobal("fetch", f);
  expect(configured("ios")).toBe(false);
  await expect(sendPush("ios", "x", today)).rejects.toThrow();
  expect(f).not.toHaveBeenCalled();
});
it("APNs en bac à sable, jeton expiré et texte générique", async () => {
  for (const [k, v] of Object.entries({
    MG_PUSH_ENABLED: "true",
    APNS_ENV: "sandbox",
    APNS_TEAM_ID: "team",
    APNS_KEY_ID: "key",
    APNS_PRIVATE_KEY: await exportPKCS8(
      (await generateKeyPair("ES256", { extractable: true })).privateKey,
    ),
  }))
    vi.stubEnv(k, v);
  const f = vi.fn(async () => new Response(null, { status: 410 }));
  vi.stubGlobal("fetch", f);
  const token = "a".repeat(64);
  expect(await sendPush("ios", token, today)).toBe("expired");
  const r = pushRequest("ios", token, today);
  expect(r.url).toBe("https://api.sandbox.push.apple.com/3/device/" + token);
  expect(Object.keys(r.payload).sort()).toEqual(["aps", "route"]);
  const test = pushRequest("ios", token, today, "test");
  expect(test.headers["apns-collapse-id"]).not.toBe(r.headers["apns-collapse-id"]);
  expect(JSON.stringify(test.payload)).toContain("Notification de test");
});
it("FCM v1 distingue un appareil désinscrit d’une erreur de projet", async () => {
  for (const [k, v] of Object.entries({
    MG_PUSH_ENABLED: "true",
    FCM_PROJECT_ID: "mes-garanties-preproduct-adae6",
    FCM_CLIENT_EMAIL: "service@example.invalid",
    FCM_PRIVATE_KEY: await exportPKCS8(
      (await generateKeyPair("RS256", { extractable: true })).privateKey,
    ),
  }))
    vi.stubEnv(k, v);
  const f = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: "test" }))
    .mockResolvedValueOnce(
      Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }),
    )
    .mockResolvedValueOnce(Response.json({ error: {} }, { status: 404 }));
  vi.stubGlobal("fetch", f);
  expect(await sendPush("android", "token", today)).toBe("expired");
  expect(f.mock.calls[1]![0]).toBe(
    "https://fcm.googleapis.com/v1/projects/mes-garanties-preproduct-adae6/messages:send",
  );
  await expect(sendPush("android", "token", today)).rejects.toThrow("provider_error");
  vi.stubEnv("FCM_PROJECT_ID", "un-autre-projet");
  expect(configured("android")).toBe(false);
});
