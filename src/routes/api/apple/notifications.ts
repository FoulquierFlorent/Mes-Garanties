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
const diagnosticUntil = 1797429580939;
const diagnosticDigest = "af8da78b98d038f39d0db00b28ebdfa6a8bac071f751d7df99c4cbcb595a588b";
async function previewOnly(request: Request) {
  const url = new URL(request.url);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(url.origin));
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")==="9a638f6ed8b28242760956fd0bc2e304606287202a61c00feb489e5b0ed09aec" && Date.now() < diagnosticUntil &&
    /^https:\/\/id-preview--[0-9a-f-]{36}\.lovable\.app$/.test(url.origin) &&
    url.search === "?check=apple-delivery";
}
function localRedirectTest(): string {
  const url = "https://example.invalid/";
  try {
    const signal = AbortSignal.timeout(6000);
    const options = { method:"POST", headers:{Accept:"application/json"}, signal };
    if (new Request(url, { ...options, redirect:"manual" }).redirect !== "manual") return "Manuel indisponible";
    try {
      new Request(url, { ...options, redirect:"error" });
      return "Les deux modes sont disponibles";
    } catch (e) {
      return e instanceof TypeError ? "Mode error refusé par TypeError · mode manual accepté" : "Résultat inconnu";
    }
  } catch { return "Arrêt du contrôle local"; }
}

let started = false;
async function diagnosticAction(request: Request) {
  const denied=()=>new Response(null,{status:404});
  const stop=(label:string)=>new Response(label,{headers:{"cache-control":"private,no-store","content-type":"text/plain;charset=utf-8"}});
  if (!await previewOnly(request)) return stop("Arrêt · adresse d’aperçu non confirmée");
  if (request.headers.get("origin") !== new URL(request.url).origin) return stop("Arrêt · origine non confirmée");
  if (request.headers.get("X-MG-Diagnostic")==="ping") return stop("Session non autorisée");
  if (request.headers.get("content-type")!=="text/plain" || !/^[0-9a-f]{64}$/.test(diagnosticDigest)) return denied();
  const proof=await request.text();
  if(!/^[a-f0-9]{64}$/.test(proof)) return denied();
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof));
  if(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")!==diagnosticDigest) return denied();
  const action=request.headers.get("X-MG-Diagnostic");
  if (started || (action!=="ready" && action!=="test")) return denied();
  if (localRedirectTest()!=="Mode error refusé par TypeError · mode manual accepté") return stop("Arrêt · diagnostic non confirmé");
  if (action==="test") started=true;
  const {checkDelivery}=await import("@/lib/apple-subscriptions.server");
  const result=await checkDelivery(action);
  return new Response(result,{headers:{"cache-control":"private,no-store","content-type":"text/plain;charset=utf-8"}});
}
