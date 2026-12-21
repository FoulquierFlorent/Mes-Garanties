import { it, expect, vi, beforeEach } from "vitest";
const f = vi.hoisted(() => ({
  manage: vi.fn(),
  check: vi.fn(),
  request: vi.fn(),
  register: vi.fn(),
  remove: vi.fn(),
  unregister: vi.fn(),
  delivered: vi.fn(),
  channel: vi.fn(),
  platform: vi.fn(),
  setup: vi.fn(),
  listener: vi.fn(),
  appListener: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isPluginAvailable: () => true },
  registerPlugin: () => ({ check: f.setup }),
}));
vi.mock("@capacitor/app", () => ({ App: { addListener: f.appListener } }));
vi.mock("@/lib/platform", () => ({ getPlatform: f.platform }));
vi.mock("@/lib/push.functions", () => ({ managePush: f.manage }));
vi.mock("@capacitor/push-notifications", () => ({
  PushNotifications: {
    register: f.register,
    unregister: f.unregister,
    removeAllDeliveredNotifications: f.delivered,
    addListener: f.listener,
    checkPermissions: f.check,
    requestPermissions: f.request,
    createChannel: f.channel,
  },
}));
import {
  setDevice,
  listenForCalendar,
  listenForPushResume,
  clearPushAfterLogout,
  sendDeviceTest,
} from "@/lib/native-push";
beforeEach(() => {
  vi.resetAllMocks();
  f.platform.mockReturnValue("ios");
  f.setup.mockResolvedValue({ ready: true });
  f.check.mockResolvedValue({ receive: "prompt" });
  f.request.mockResolvedValue({ receive: "granted" });
  f.manage.mockImplementation(async ({ data }) => ({
    ready: true,
    enabled: data.action === "enable",
  }));
  f.unregister.mockResolvedValue(undefined);
  f.delivered.mockResolvedValue(undefined);
  f.listener.mockResolvedValue({ remove: f.remove });
  f.appListener.mockResolvedValue({ remove: f.remove });
  f.register.mockImplementation(async () => f.listener.mock.calls[0]![1]({ value: "token" }));
});
it("aucune demande au démarrage sans accord", async () => {
  expect(await setDevice("u", "refresh")).toBe("off");
  expect(f.request).not.toHaveBeenCalled();
  expect(f.register).not.toHaveBeenCalled();
});
it.each(["android", "ios"])(
  "inscription volontaire avec retrait des écouteurs sur %s",
  async (os) => {
    f.platform.mockReturnValue(os);
    expect(await setDevice("u", "enable")).toBe("on");
    expect(f.manage).toHaveBeenLastCalledWith({
      data: { user: "u", os, action: "enable", token: "token" },
    });
    expect(f.remove).toHaveBeenCalledTimes(2);
    expect(f.channel).toHaveBeenCalledTimes(os === "ios" ? 0 : 1);
  },
);
it("ne lance pas Firebase quand la configuration manque", async () => {
  f.platform.mockReturnValue("android");
  f.setup.mockResolvedValue({ ready: false });
  expect(await setDevice("u", "enable")).toBe("unavailable");
  expect(f.request).not.toHaveBeenCalled();
  expect(f.register).not.toHaveBeenCalled();
});
it("refus sans inscription", async () => {
  f.request.mockResolvedValue({ receive: "denied" });
  expect(await setDevice("u", "enable")).toBe("denied");
  expect(f.register).not.toHaveBeenCalled();
});
it("désactive et vide le centre de notifications", async () => {
  expect(await setDevice("u", "disable")).toBe("off");
  expect(f.unregister).toHaveBeenCalledOnce();
  expect(f.delivered).toHaveBeenCalledOnce();
});
it("un échec natif ne confirme jamais une inscription", async () => {
  f.register.mockRejectedValue(new Error("offline"));
  await expect(setDevice("u", "enable")).rejects.toThrow();
  expect(f.remove).toHaveBeenCalledTimes(2);
  expect(f.manage).toHaveBeenCalledTimes(1);
});
it("n’accepte que la route calendrier", async () => {
  const go = vi.fn();
  await listenForCalendar(go);
  const cb = f.listener.mock.calls[0]![1];
  cb({ notification: { data: { route: "https://example.invalid" } } });
  expect(go).not.toHaveBeenCalled();
  cb({ notification: { data: { route: "calendar" } } });
  expect(go).toHaveBeenCalledOnce();
});

it("désactivation si les réglages Android bloquent les notifications", async () => {
  f.platform.mockReturnValue("android");
  f.setup.mockResolvedValue({ ready: true, notificationsEnabled: false });
  f.check.mockResolvedValue({ receive: "granted" });
  f.manage.mockResolvedValueOnce({ ready: true, enabled: true });
  expect(await setDevice("u", "refresh")).toBe("denied");
  expect(f.manage).toHaveBeenLastCalledWith({
    data: { user: "u", os: "android", action: "disable", token: undefined },
  });
  expect(f.unregister).toHaveBeenCalledOnce();
  expect(f.register).not.toHaveBeenCalled();
});
it("revalide le jeton au retour de l’application sans redemander la permission", async () => {
  const refresh = vi.fn();
  await listenForPushResume(refresh);
  const cb = f.appListener.mock.calls[0]![1];
  cb({ isActive: false });
  cb({ isActive: true });
  expect(refresh).toHaveBeenCalledOnce();
  f.manage.mockResolvedValueOnce({ ready: true, enabled: true });
  f.check.mockResolvedValue({ receive: "granted" });
  expect(await setDevice("u", "refresh")).toBe("on");
  expect(f.request).not.toHaveBeenCalled();
});
it("efface les notifications livrées en fin de session sans requête serveur avec un JWT révoqué", async () => {
  await clearPushAfterLogout();
  expect(f.delivered).toHaveBeenCalledOnce();
  expect(f.unregister).toHaveBeenCalledOnce();
  expect(f.manage).not.toHaveBeenCalled();
});
it("interdit l'envoi de recette hors de l'origine de préproduction", async () => {
  expect(await sendDeviceTest("u")).toBe(false);
  expect(f.manage).not.toHaveBeenCalled();
});
