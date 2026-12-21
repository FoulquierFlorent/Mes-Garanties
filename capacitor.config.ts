import type { CapacitorConfig } from "@capacitor/cli";

const stagingOrigin = process.env["MES_GARANTIES_NATIVE_TEST_ORIGIN"]?.trim();
const serverUrl = stagingOrigin ? new URL(stagingOrigin) : new URL("https://mesgaranties.com");
if (serverUrl.protocol !== "https:" || serverUrl.username || serverUrl.password ||
    serverUrl.pathname !== "/" || serverUrl.search || serverUrl.hash) {
  throw new Error("MES_GARANTIES_NATIVE_TEST_ORIGIN doit être une origine HTTPS sans chemin ni identifiants.");
}

const config: CapacitorConfig = {
  appId: "com.mesgaranties.app",
  appName: "Mes Garanties",
  webDir: "capacitor-fallback",
  server: {
    url: serverUrl.origin,
    cleartext: false,
    allowNavigation: stagingOrigin ? [serverUrl.host] : ["mesgaranties.com", "www.mesgaranties.com"],
    errorPath: "offline.html",
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    // CSS owns the safe areas; WKWebView must not apply a second native inset.
    contentInset: "never",
  },
  plugins: {
    PushNotifications: { presentationOptions: ["alert", "sound"] },
    SplashScreen: {
      backgroundColor: "#faf7f2",
      launchShowDuration: 1500,
      launchAutoHide: true,
      showSpinner: false,
      androidScaleType: "CENTER_INSIDE",
    },
  },
};

export default config;