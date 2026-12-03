import type { Session } from "@supabase/supabase-js";

let appleGrant: { userId: string; token: string; expiresAt: number } | undefined;

export function rememberAppleProviderRefreshToken(userId: string, token?: string) {
  appleGrant = token ? { userId, token, expiresAt: Date.now() + 15 * 60_000 } : undefined;
}

export function appleProviderRefreshToken(session: Session | null) {
  if (!session) return undefined;
  if (appleGrant?.userId === session.user.id && appleGrant.expiresAt > Date.now())
    return appleGrant.token;
  const provider = session.user.app_metadata.provider;
  if (provider === "apple") return session.provider_refresh_token ?? undefined;
  return undefined;
}
