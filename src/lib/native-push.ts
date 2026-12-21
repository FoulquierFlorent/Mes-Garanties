import { Capacitor, registerPlugin } from "@capacitor/core";
import { PushNotifications as push } from "@capacitor/push-notifications";
import { managePush } from "./push.functions";
import { getPlatform } from "./platform";
import { App } from "@capacitor/app";
import { STAGING_ORIGIN } from "./staging-oauth-policy";

const setup = registerPlugin<{
  check: () => Promise<{
    ready: boolean;
    notificationsEnabled?: boolean;
    channelEnabled?: boolean;
  }>;
}>("PushSetup");
export function supportsPush() {
  return getPlatform() !== "web" && Capacitor.isPluginAvailable("PushNotifications");
}
export async function deviceAction(
  user: string,
  action: "status" | "enable" | "disable" | "refresh",
) {
  const os = getPlatform();
  if (os === "web" || !supportsPush()) return "unavailable";
  const update = (mode: "enable" | "disable" | "status", token?: string) =>
    managePush({ data: { os, user, action: mode, token } });
  if (action === "disable") {
    await update("disable");
    await clearLocalDevice();
    return "off";
  }
  if (os === "android" && !(await setup.check()).ready) return "unavailable";
  const state = await update("status");
  if (!state.ready) return "unavailable";
  let permission = await push.checkPermissions();
  if (action === "enable" && permission.receive !== "granted")
    permission = await push.requestPermissions();
  const settings = os === "android" ? await setup.check() : null;
  if (
    permission.receive !== "granted" ||
    settings?.notificationsEnabled === false ||
    settings?.channelEnabled === false
  ) {
    if (state.enabled) {
      await update("disable");
      await clearLocalDevice();
    }
    return permission.receive === "denied" ||
      settings?.notificationsEnabled === false ||
      settings?.channelEnabled === false
      ? "denied"
      : "off";
  }
  if (action === "status" || (action === "refresh" && !state.enabled))
    return state.enabled ? "on" : "off";
  if (os === "android")
    await push.createChannel({
      id: "garanties",
      name: "Rappels de garantie",
      importance: 3,
      visibility: 0,
    });
  let success: (t: string) => void = () => {},
    fail: () => void = () => {};
  const token = new Promise<string>((resolve, reject) => {
    success = resolve;
    fail = () => reject(new Error("registration_failed"));
  });
  const registered = await push.addListener("registration", (t) => success(t.value));
  try {
    const error = await push.addListener("registrationError", fail);
    const timer = setTimeout(fail, 15000);
    try {
      void push.register().catch(fail);
      const saved = await update("enable", await token);
      if (!saved.enabled) throw new Error("registration_failed");
      return "on";
    } finally {
      clearTimeout(timer);
      await error.remove();
    }
  } finally {
    await registered.remove();
  }
}
let tail: Promise<unknown> = Promise.resolve();
function queue<T>(task: () => Promise<T>) {
  const job = tail.then(task);
  tail = job.catch(() => {});
  return job;
}
export function setDevice(...args: Parameters<typeof deviceAction>) {
  return queue(() => deviceAction(...args));
}
async function clearLocalDevice() {
  if (!supportsPush()) return;
  // Without a Firebase client the Android plugin cannot unregister a token.
  const ready =
    getPlatform() !== "android" || (await setup.check().catch(() => ({ ready: false }))).ready;
  if (ready) await push.unregister().catch(() => {});
  await push.removeAllDeliveredNotifications().catch(() => {});
}
export async function clearPushAfterLogout() {
  if (!supportsPush()) return;
  await queue(clearLocalDevice);
}
export function isPushTestOrigin() {
  return typeof window !== "undefined" && window.location.origin === STAGING_ORIGIN;
}
export function sendDeviceTest(user: string) {
  return queue(async () => {
    const os = getPlatform();
    if (os === "web" || !supportsPush() || !isPushTestOrigin()) return false;
    if ((await deviceAction(user, "status")) !== "on") return false;
    const result = await managePush({ data: { action: "test", os, user } });
    return result.testAccepted === true;
  });
}
export function listenForPushResume(resume: () => void) {
  return App.addListener("appStateChange", ({ isActive }) => {
    if (isActive) resume();
  });
}
export async function listenForCalendar(open: () => void) {
  return push.addListener("pushNotificationActionPerformed", (event) => {
    if (event.notification.data?.route === "calendar") open();
  });
}
