import { expect, it, vi } from "vitest";
import { authenticateGooglePlayNotification } from "../lib/google-play-notifications.server";

function encode(input: Uint8Array) {
  return btoa(String.fromCharCode(...input)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

it("checks the Google push identity and signature before processing a notification", async () => {
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const pair = await crypto.subtle.generateKey(
    { ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true, ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ keys: [{ ...jwk, kid: "test" }] })));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("GOOGLE_PLAY_PUBSUB_AUDIENCE", "test-audience");
  vi.stubEnv("GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT", "push@example.invalid");

  const json = (value: object) => encode(new TextEncoder().encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1000);
  const header = json({ alg: "RS256", kid: "test" });
  const claims = {
    iss: "https://accounts.google.com", aud: "test-audience", iat: now, exp: now + 300,
    email: "push@example.invalid", email_verified: true,
  };
  const payload = json(claims);
  const unsigned = `${header}.${payload}`;
  const signature = encode(new Uint8Array(await crypto.subtle.sign(
    algorithm, pair.privateKey, new TextEncoder().encode(unsigned),
  )));
  try {
    await expect(authenticateGooglePlayNotification(`Bearer ${unsigned}.${signature}`)).resolves.toBe(true);
    await expect(authenticateGooglePlayNotification(`Bearer ${unsigned}.AAAA`)).resolves.toBe(false);
    await expect(authenticateGooglePlayNotification(`Bearer ${header}.${json({ ...claims, aud: "wrong" })}.${signature}`))
      .resolves.toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
