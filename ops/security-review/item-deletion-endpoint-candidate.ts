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
    // Use the caller's authenticated client and RLS for the destructive database operation.
    // Only the item's owner may request this operation; household membership alone is insufficient.
    const { data: removed, error } = await context.supabase.from("items")
      .delete().eq("id", data.itemId).eq("user_id", context.userId).select("id").maybeSingle();
    if (error || removed?.id !== data.itemId) return failure;

    // The transactional AFTER DELETE trigger queues cleanup. Only the leased worker removes files.
    return { deleted: true, fileCleanupWarning: false };
  });
