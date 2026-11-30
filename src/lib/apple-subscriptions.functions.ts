import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const checkAppleSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ originalTransactionId: z.string().regex(/^\d{1,32}$/) }))
  .handler(async ({ context, data }) => {
    const { verifyAppleSubscription } = await import("./apple-subscriptions.server");
    const subscription = await verifyAppleSubscription(data.originalTransactionId, context.userId);
    return subscription?.active
      ? { plan: subscription.plan, expiresAt: subscription.expiresAt }
      : null;
  });
