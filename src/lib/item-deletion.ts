import { deleteItemOnServer } from "./item-deletion.functions";
import { supabase } from "@/integrations/supabase/client";

export async function deleteItemWithFiles(itemId: string): Promise<{ deleted: boolean; fileCleanupWarning: boolean }> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) return { deleted: false, fileCleanupWarning: false };
    return await deleteItemOnServer({ data: { itemId }, headers: { Authorization: "Bearer " + data.session.access_token } });
  } catch {
    return { deleted: false, fileCleanupWarning: false };
  }
}
