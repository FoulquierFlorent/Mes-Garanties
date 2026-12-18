import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const request = z.object({ itemId: z.string().uuid(), confirmed: z.literal(true) }).strict();

export const deleteItemWithFiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: z.infer<typeof request>) => request.parse(value))
  .handler(async ({ context, data }) => {
    const { deleteAuthorizedItem } = await import("./item-deletion.server");
    return deleteAuthorizedItem(context.supabase, data.itemId.toLowerCase());
  });
