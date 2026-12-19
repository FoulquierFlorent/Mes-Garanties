import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const deleteItemOnServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { itemId: string }) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input?.itemId ?? "")) throw new Error("Objet invalide");
    return { itemId: input.itemId };
  })
  .handler(async ({ data, context }) => {
    const failure = { deleted: false, fileCleanupWarning: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Use the caller's authenticated client and RLS for the destructive database operation.
    // Only the item's owner may request this operation; household membership alone is insufficient.
    const { data: removed, error } = await context.supabase.from("items")
      .delete().eq("id", data.itemId).eq("user_id", context.userId).select("id").maybeSingle();
    if (error || removed?.id !== data.itemId) return failure;

    // The row is confirmed deleted. Elevated storage access is limited to its exact UUID prefix.
    let fileCleanupWarning = false;
    for (const bucket of ["receipts", "item-photos"] as const) {
      try {
        const storage = supabaseAdmin.storage.from(bucket);
        for (;;) {
          const { data: files, error: listError } = await storage.list(data.itemId, { limit: 100 });
          if (listError) { fileCleanupWarning = true; break; }
          const names = (files ?? []).map(f => f.name);
          if (!names.length) break;
          if ((files ?? []).some(f => !f.id) || names.some(n => !n || n.includes("/") || n === "." || n === "..")) {
            fileCleanupWarning = true; break;
          }
          const paths = names.map(n => data.itemId + "/" + n);
          const { data: deleted, error: cleanupError } = await storage.remove(paths);
          if (cleanupError || !deleted || deleted.length !== paths.length) { fileCleanupWarning = true; break; }
        }
      } catch { fileCleanupWarning = true; }
    }
    return { deleted: true, fileCleanupWarning };
  });
