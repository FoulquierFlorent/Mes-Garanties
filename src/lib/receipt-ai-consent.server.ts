import { supabaseAdmin } from "@/integrations/supabase/client.server";

const metadataKey = "receipt_ai_consent";
// Bump when purposes or recipients change so the previous grant cannot authorize a new use.
const revision = 1;

export async function hasReceiptAiConsent(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || data.user?.id !== userId) return false;
  const consent = data.user.app_metadata[metadataKey] as {
    revision?: number;
    granted?: boolean;
  } | null;
  return consent?.revision === revision && consent.granted === true;
}

export async function saveReceiptAiConsent(userId: string, granted: boolean): Promise<boolean> {
  const { data, error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    app_metadata: { [metadataKey]: { revision, granted, changedAt: new Date().toISOString() } },
  });
  if (error || data.user?.id !== userId) throw new Error("receipt_ai_consent_not_saved");
  return granted;
}
