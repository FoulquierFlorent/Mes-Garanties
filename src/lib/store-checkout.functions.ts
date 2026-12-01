import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const cancelStoreCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    householdId: z.string().uuid(),
    store: z.enum(["apple", "google"]),
    reservationId: z.string().uuid(),
  }))
  .handler(async ({ context, data }) => {
    const { finishStoreCheckout } = await import("./store-checkout.server");
    await finishStoreCheckout(data.householdId, context.userId, data.store, data.reservationId);
  });
