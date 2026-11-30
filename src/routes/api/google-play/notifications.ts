import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/google-play/notifications")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (process.env["GOOGLE_PLAY_PURCHASES_ENABLED"] !== "true") return new Response(null, { status: 404 });
        const { authenticateGooglePlayNotification, handleGooglePlayNotification } =
          await import("@/lib/google-play-notifications.server");
        try {
          if (!await authenticateGooglePlayNotification(request.headers.get("Authorization"))) {
            return new Response(null, { status: 401 });
          }
          await handleGooglePlayNotification(await request.json());
          return new Response(null, { status: 204 });
        } catch {
          return new Response(null, { status: 503 });
        }
      },
    },
  },
});
