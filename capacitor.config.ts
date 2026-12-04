import type { CapacitorConfig } from "@capacitor/cli";

const stagingOrigin = process.env["MES_GARANTIES_NATIVE_TEST_ORIGIN"]?.trim();
const serverUrl = stagingOrigin ? new URL(stagingOrigin) : new URL("https://mesgaranties.com");
const reviewEnabled = process.env["MES_GARANTIES_APP_REVIEW_ENABLED"] === "true";
const reviewHost = "mes-garanties-staging.foulquier-f.workers.dev";
if (reviewEnabled && stagingOrigin) throw new Error("Le parcours App Review exige un démarrage sur le site public.");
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
    allowNavigation: stagingOrigin ? [serverUrl.host] : [
      "mesgaranties.com", "www.mesgaranties.com", ...(reviewEnabled ? [reviewHost] : []),
    ],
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