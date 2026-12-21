import { STAGING_SUPABASE_URL } from "./staging-oauth-policy";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const stagingFirebase = "mes-garanties-preproduct-adae6";

// Fail closed: the test deployment must point at both dedicated test projects.
// A production deployment is deliberately not enabled by these candidate changes.
export function pushTestUsers(): Set<string> {
  const list = (process.env["MG_PUSH_TEST_USER_IDS"] ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase());
  if (list.length === 0 || !list.every((id) => uuid.test(id))) return new Set();
  return new Set(list);
}
export function isPushTestMode() {
  return (
    process.env["MG_PUSH_ENABLED"] === "true" &&
    process.env["MG_PUSH_MODE"] === "preproduction" &&
    process.env["SUPABASE_URL"] === STAGING_SUPABASE_URL &&
    pushTestUsers().size > 0
  );
}
export function canTestPush(user: string) {
  return isPushTestMode() && pushTestUsers().has(user.toLowerCase());
}
export function allowsTestCron() {
  return isPushTestMode() && process.env["MG_PUSH_TEST_CRON_ENABLED"] === "true";
}
export function correctTestFirebase(project: string | undefined) {
  return project === stagingFirebase;
}
