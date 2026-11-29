import { afterEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  addListener: vi.fn(async (_event: string, _listener: unknown) => ({ remove: async () => {} })),
  hide: vi.fn(async () => {}),
}));

vi.mock("@capacitor/app", () => ({ App: { addListener: native.addListener, exitApp: vi.fn() } }));
vi.mock("@capacitor/browser", () => ({ Browser: { open: vi.fn(), close: vi.fn(async () => {}) } }));
vi.mock("@capacitor/filesystem", () => ({ Directory: { Cache: "CACHE" }, Filesystem: { writeFile: vi.fn() } }));
vi.mock("@capacitor/share", () => ({ Share: { share: vi.fn() } }));
vi.mock("@capacitor/splash-screen", () => ({ SplashScreen: { hide: native.hide } }));
vi.mock("@/lib/authenticated-download", () => ({ registerNativeFileDownloader: vi.fn() }));
vi.mock("@/lib/mobile-auth", () => ({ registerNativeOAuthHandler: vi.fn() }));

afterEach(() => {
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  vi.clearAllMocks();
  vi.resetModules();
});

it("initializes iOS without requesting the Android-only back button", async () => {
  (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios" };
  const { initCapacitorBridge } = await import("@/lib/capacitor-bridge");
  await initCapacitorBridge();
  expect(native.addListener.mock.calls.map((call) => call[0])).toEqual(["appUrlOpen"]);
  expect(native.hide).toHaveBeenCalledTimes(1);
});

it("preserves the Android back button and return listener", async () => {
  (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" };
  const { initCapacitorBridge } = await import("@/lib/capacitor-bridge");
  await initCapacitorBridge();
  expect(native.addListener.mock.calls.map((call) => call[0])).toEqual(["backButton", "appUrlOpen"]);
  expect(native.hide).toHaveBeenCalledTimes(1);
});