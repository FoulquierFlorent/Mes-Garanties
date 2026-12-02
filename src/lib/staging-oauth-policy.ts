// Preproduction only. Never accept arbitrary origins or provider callback destinations.
export const STAGING_ORIGIN = "https://mes-garanties-staging.foulquier-f.workers.dev";
export const STAGING_SUPABASE_URL = "https://suavbysbjsrfjwwolrnt.supabase.co";
export const STAGING_CALLBACK = "com.mesgaranties.app://oauth-callback";
export type StagingProvider = "apple" | "google";

export function isStagingOrigin(origin: string): boolean {
  return origin === STAGING_ORIGIN;
}

export function validateStagingAuthorizeUrl(raw: string, provider: StagingProvider): string {
  const url = new URL(raw);
  const params = url.searchParams;
  // The SDK keeps the WebView in place and may request a JSON response. The
  // native browser session needs the normal HTTP redirect from /authorize.
  const skipRedirect = params.getAll("skip_http_redirect");
  if (skipRedirect.length > 0) {
    if (skipRedirect.length !== 1 || skipRedirect[0] !== "true") {
      throw new Error("invalid_staging_authorize_url");
    }
    params.delete("skip_http_redirect");
  }
  const expected = ["provider", "redirect_to", "code_challenge", "code_challenge_method"];
  if (url.origin !== STAGING_SUPABASE_URL || url.pathname !== "/auth/v1/authorize" ||
      url.username || url.password || url.hash ||
      [...params.keys()].some(k => !expected.includes(k)) ||
      expected.some(k => params.getAll(k).length !== 1) ||
      params.get("provider") !== provider || params.get("redirect_to") !== STAGING_CALLBACK ||
      params.get("code_challenge_method")?.toLowerCase() !== "s256" ||
      !/^[A-Za-z0-9_-]{43}$/.test(params.get("code_challenge") ?? "")) {
    throw new Error("invalid_staging_authorize_url");
  }
  return url.href;
}

export function readStagingOAuthCode(raw: string): string {
  const callback = new URL(raw);
  const params = callback.searchParams;
  if (callback.protocol !== "com.mesgaranties.app:" || callback.hostname !== "oauth-callback" ||
      callback.pathname !== "" || callback.username || callback.password || callback.port || callback.hash ||
      [...params.keys()].some(k => k !== "code") || params.getAll("code").length !== 1) {
    throw new Error("invalid_staging_callback");
  }
  const code = params.get("code") ?? "";
  if (!/^[A-Za-z0-9._~-]{1,2048}$/.test(code)) throw new Error("invalid_staging_code");
  return code;
}
