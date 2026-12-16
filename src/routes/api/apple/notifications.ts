import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const notification = z.object({ signedPayload: z.string().min(1).max(64_000) });

export const Route = createFileRoute("/api/apple/notifications")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (request.headers.has("X-MG-Diagnostic")) return diagnosticAction(request);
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

// Short-lived maintenance screen for an authenticated Lovable preview only.
const diagnosticUntil = 1797428084717;
const diagnosticDigest = "locked";
function previewOnly(request: Request) {
  const url = new URL(request.url);
  return import.meta.env.DEV && Date.now() < diagnosticUntil &&
    /^https:\/\/id-preview--[0-9a-f-]{36}\.lovable\.app$/.test(url.origin) &&
    url.search === "?check=apple-delivery";
}
let started = false;
async function diagnosticAction(request: Request) {
  if (request.headers.get("X-MG-Diagnostic")==="ping") return new Response(
    !import.meta.env.DEV ? "Aperçu compilé" : !previewOnly(request) ? "Hôte interne" :
      request.headers.get("origin") !== new URL(request.url).origin ? "Origine distincte" : "Aperçu prêt",
    {headers:{"cache-control":"private,no-store","content-type":"text/plain;charset=utf-8"}});
  const denied=()=>new Response(null,{status:404});
  if (!previewOnly(request) || request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type")!=="text/plain" || !/^[0-9a-f]{64}$/.test(diagnosticDigest)) return denied();
  const proof=await request.text();
  if(!/^[a-f0-9]{64}$/.test(proof)) return denied();
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof));
  if(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")!==diagnosticDigest) return denied();
  const action=request.headers.get("X-MG-Diagnostic");
  if (started || (action!=="ready" && action!=="test")) return denied();
  if (action==="test") started=true;
  const {checkDelivery}=await import("@/lib/apple-subscriptions.server");
  const result=await checkDelivery(action);
  return new Response(result,{headers:{"cache-control":"private,no-store","content-type":"text/plain;charset=utf-8"}});
}
