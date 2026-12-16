import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const notification = z.object({ signedPayload: z.string().min(1).max(64_000) });

export const Route = createFileRoute("/api/apple/notifications")({
  server: {
    handlers: {
      GET: ({ request }) => diagnosticPanel(request),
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
function diagnosticPanel(request: Request) {
  if (!previewOnly(request)) return new Response(null, {status:404});
  const nonce = crypto.randomUUID();
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mes Garanties · Vérification Apple</title>
  <h1>Notification de test Apple</h1>
  <p>Serveur de production · Aucun achat · Envoi unique</p>
  <p id="proof">Initialisation locale</p>
  <button id="send" disabled>Demander le test unique</button>
  <p id="result" role="status"></p>
  <script nonce="${nonce}">
  (async () => {
    const name="mg-temp-apple-delivery";
    const hex = a=>Array.from(new Uint8Array(a),v=>v.toString(16).padStart(2,"0")).join("");
    if(sessionStorage.getItem(name)==="used") {
      document.querySelector("#proof").textContent="Demande déjà lancée, ne pas renvoyer.";
      return;
    }
    const proof = sessionStorage.getItem(name) || hex(crypto.getRandomValues(new Uint8Array(32)));
    sessionStorage.setItem(name,proof);
    const digest = hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof)));
    const btn = document.querySelector("#send"), out = document.querySelector("#result");
    document.querySelector("#proof").textContent="Empreinte publique de cette session · "+digest;
    async function run(action) {
      const r = await fetch(location.href,{method:"POST",redirect:"error",cache:"no-store",
        headers:{"content-type":"text/plain","X-MG-Diagnostic":action},body:proof});
      return r.ok ? (await r.text()).slice(0,120) : "Accès refusé · HTTP "+r.status;
    }
    if (digest !== "${diagnosticDigest}") {out.textContent="En attente d’autorisation";return;}
    const readiness=await run("ready");
    out.textContent=readiness;
    if (readiness!=="Prêt") return;
    btn.disabled=false;
    btn.onclick=async()=>{
      if(btn.disabled || sessionStorage.getItem(name)!==proof) return;
      btn.disabled=true;
      sessionStorage.setItem(name,"used");
      out.textContent="Contrôle en cours";
      try { out.textContent=await run("test"); }
      catch { out.textContent="État indéterminé · ne pas renvoyer"; }
    };
  })();
  </script></html>`, {headers: {
    "content-type":"text/html;charset=utf-8","cache-control":"private,no-store",
    "referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow",
    "content-security-policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
  }});
}
let started = false;
async function diagnosticAction(request: Request) {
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
