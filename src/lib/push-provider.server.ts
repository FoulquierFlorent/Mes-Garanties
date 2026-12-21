import { SignJWT, importPKCS8 } from "jose";
import { isPushTestMode, correctTestFirebase } from "./push-policy.server";
export type OS = "ios" | "android";
const keys = {
  ios: ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY"],
  android: ["FCM_PROJECT_ID", "FCM_CLIENT_EMAIL", "FCM_PRIVATE_KEY"],
};
export function configured(os: OS) {
  return (
    isPushTestMode() &&
    keys[os].every((k) => !!process.env[k]?.trim()) &&
    (os === "ios"
      ? ["sandbox", "production"].includes(process.env["APNS_ENV"] ?? "")
      : correctTestFirebase(process.env["FCM_PROJECT_ID"]))
  );
}
const oauth = "https://oauth2.googleapis.com/token";
const cache = new Map<OS, { value: string; until: number }>();
async function credentials(os: OS) {
  const previous = cache.get(os);
  if (previous && previous.until > Date.now()) return previous.value;
  const env = process.env;
  const ios = os === "ios";
  const alg = ios ? "ES256" : "RS256";
  const key = await importPKCS8(
    (ios ? env["APNS_PRIVATE_KEY"]! : env["FCM_PRIVATE_KEY"]!).replace(/\\n/g, "\n"),
    alg,
  );
  let jwt = new SignJWT(ios ? {} : { scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setIssuer(ios ? env["APNS_TEAM_ID"]! : env["FCM_CLIENT_EMAIL"]!)
    .setIssuedAt()
    .setProtectedHeader(ios ? { alg, kid: env["APNS_KEY_ID"]! } : { alg, typ: "JWT" });
  if (!ios) jwt = jwt.setAudience(oauth).setExpirationTime("55m");
  let value = await jwt.sign(key);
  if (!ios) {
    const r = await fetch(oauth, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: value,
      }),
    });
    if (!r.ok) throw new Error("oauth_failed");
    const data = (await r.json()) as { access_token?: string };
    if (!data.access_token) throw new Error("missing_token");
    value = data.access_token;
  }
  cache.set(os, { value, until: Date.now() + 45 * 60000 });
  return value;
}
export function pushRequest(
  os: OS,
  token: string,
  day: string,
  kind: "reminder" | "test" = "reminder",
) {
  const notice = {
    title: "Mes Garanties",
    body:
      kind === "test"
        ? "Notification de test. Ouvrez votre calendrier."
        : "Vous avez un rappel à consulter dans votre calendrier.",
  };
  const group = "garanties-" + (kind === "test" ? "test-" : "") + day;
  if (os === "ios") {
    if (!/^[a-f0-9]{32,512}$/i.test(token)) throw new Error("invalid_token");
    const host =
      process.env["APNS_ENV"] === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    return {
      url: "https://" + host + "/3/device/" + token,
      headers: {
        "apns-topic": "com.mesgaranties.app",
        "apns-push-type": "alert",
        "apns-collapse-id": group,
        "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600),
      } as Record<string, string>,
      payload: { aps: { alert: notice, sound: "default" }, route: "calendar" },
    };
  }
  return {
    url:
      "https://fcm.googleapis.com/v1/projects/" + process.env["FCM_PROJECT_ID"] + "/messages:send",
    headers: {} as Record<string, string>,
    payload: {
      message: {
        token,
        notification: notice,
        data: { route: "calendar" },
        android: {
          ttl: "3600s",
          collapse_key: group,
          notification: { tag: group, channel_id: "garanties", icon: "ic_warranty" },
        },
      },
    },
  };
}
export async function sendPush(
  os: OS,
  token: string,
  day: string,
  kind: "reminder" | "test" = "reminder",
) {
  if (!configured(os)) throw new Error("push_disabled");
  const { url, headers, payload } = pushRequest(os, token, day, kind);
  const r = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      ...headers,
      authorization: "bearer " + (await credentials(os)),
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (r.ok) return "sent";
  if (r.status === 401 || r.status === 403) cache.delete(os);
  if (os === "ios" && r.status === 410) return "expired";
  if (os === "android" && r.status === 404) {
    const data = (await r.json()) as { error?: { details?: { errorCode?: string }[] } };
    if (data.error?.details?.some((d) => d.errorCode === "UNREGISTERED")) return "expired";
  }
  throw new Error("provider_error");
}
