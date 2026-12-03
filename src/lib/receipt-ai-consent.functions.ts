import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getReceiptAiConsent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { hasReceiptAiConsent } = await import("./receipt-ai-consent.server");
    return hasReceiptAiConsent(context.userId);
  });

export const setReceiptAiConsent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { granted: boolean }) => {
    if (typeof input?.granted !== "boolean") throw new Error("receipt_ai_consent_invalid");
    return input;
  })
  .handler(async ({ context, data }) => {
    const { saveReceiptAiConsent } = await import("./receipt-ai-consent.server");
    return saveReceiptAiConsent(context.userId, data.granted);
  });
