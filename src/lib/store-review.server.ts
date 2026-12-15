import { PARIS } from "./paris-auth";
const productionHost = "c--5dff586d-35b4-45df-97ae-ecafc1197eac-prod.lovable.cloud";

function databaseOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isStoreReviewDatabase(env = process.env) {
  const review = databaseOrigin(env["STORE_REVIEW_SUPABASE_URL"]);
  const active = databaseOrigin(env["SUPABASE_URL"]);
  if (!review || !active || active !== review || active === PARIS) return false;
  const host = new URL(active).hostname;
  return host !== productionHost && !host.endsWith("-prod.lovable.cloud");
}

// Review grants are stored only against an explicitly configured isolated database.
export function canRecordStoreReviewPurchase(userId: string, env = process.env) {
  if (!isStoreReviewDatabase(env)) return false;
  const testers =
    env["STORE_REVIEW_USER_IDS"]?.split(",").map((id) => id.trim().toLowerCase()) ?? [];
  return testers.includes(userId.toLowerCase());
}
