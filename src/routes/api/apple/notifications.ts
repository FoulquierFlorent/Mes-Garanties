import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const notification = z.object({ signedPayload: z.string().min(1).max(64_000) });

export const Route = createFileRoute("/api/apple/notifications")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAppleNotificationToken, refreshAppleSubscriptionFromNotification } =
          await import("@/lib/apple-subscriptions.server");
        if (!await isAppleNotificationToken(new URL(request.url).searchParams.get("token"))) {
          return new Response(null, { status: 404 });
        }

        const body = await request.json().catch(() => null);
        const parsed = notification.safeParse(body);
        if (!parsed.success) return new Response(null, { status: 400 });

        try {
          await refreshAppleSubscriptionFromNotification(parsed.data.signedPayload);
          return new Response(null, { status: 204 });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});
