import { STAGING_SUPABASE_URL, type StagingProvider } from "./staging-oauth-policy";

// The iOS test client must never advertise a provider that the isolated
// backend has disabled. Only read public settings, never a user's session.
export async function stagingProviders(signal: AbortSignal): Promise<StagingProvider[]> {
  const url = String(import.meta.env["VITE_SUPABASE_URL"] ?? "").replace(/\/+$/, "");
  const apikey = String(import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "");
  if (url !== STAGING_SUPABASE_URL || !apikey.startsWith("sb_publishable_")) return [];
  try {
    const response = await fetch(url + "/auth/v1/settings", {
      headers: { apikey }, credentials: "omit", redirect: "error", cache: "no-store", signal,
    });
    if (!response.ok) return [];
    const settings = await response.json();
    return (["apple", "google"] as const).filter(name => settings?.external?.[name] === true);
  } catch {
    return [];
  }
}
