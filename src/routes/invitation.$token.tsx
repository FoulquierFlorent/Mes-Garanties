import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/invitation/$token")({
  head: () => ({ meta: [
    { title: "Invitation au foyer — Mes garanties" },
    { name: "description", content: "Acceptez votre invitation à partager les garanties du foyer." },
    { property: "og:title", content: "Invitation au foyer — Mes garanties" },
    { property: "og:description", content: "Rejoignez le foyer Mes garanties avec votre invitation sécurisée." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: InvitationPage,
});

function InvitationPage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const [readyToken, setReadyToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    setError("");
    setReadyToken(null);
    const checkSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        if (session) setReadyToken(token);
        else if (++attempts < 24) timer = setTimeout(checkSession, 500);
        else setError("La connexion n’a pas abouti. Rouvrez le lien reçu par e-mail.");
      } catch {
        if (!cancelled) setError("Connexion indisponible. Rouvrez le lien reçu par e-mail.");
      }
    };
    void checkSession();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [token]);

  async function accept() {
    if (busy || readyToken !== token) return;
    setBusy(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("accept_household_invitation_private", { _token: token });
      if (rpcError || !data) {
        if (rpcError?.code === "PGRST202") setError("Le partage sécurisé est temporairement indisponible.");
        else if (rpcError?.message.includes("email_not_verified")) setError("Confirmez votre adresse e-mail avant de rouvrir cette invitation.");
        else if (rpcError?.message.includes("email_different")) setError("Ce lien appartient à une autre adresse e-mail.");
        else setError("Cette invitation est invalide, expirée ou indisponible.");
        return;
      }
      void qc.invalidateQueries({ queryKey: ["household"] });
      void qc.invalidateQueries({ queryKey: ["items"] });
      await navigate({ to: "/calendrier", replace: true });
    } catch {
      setError("Adhésion non confirmée. Vérifiez votre foyer avant de réessayer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-5 py-24 text-center">
      <h1 className="text-4xl">Invitation au foyer</h1>
      {error ? (
        <>
          <p className="mt-4 text-muted-foreground">{error}</p>
          <Button asChild className="mt-6"><Link to="/auth">Se connecter</Link></Button>
        </>
      ) : readyToken === token ? (
        <>
          <p className="mt-4 text-muted-foreground">Vos objets personnels et leurs justificatifs resteront privés. Les nouveaux objets ajoutés au foyer seront visibles par ses membres.</p>
          <div className="mt-6 grid gap-3">
            <Button disabled={busy} onClick={accept}>{busy ? "Connexion…" : "Rejoindre le foyer"}</Button>
            {!busy && <Button asChild variant="outline"><Link to="/calendrier">Annuler</Link></Button>}
          </div>
        </>
      ) : (
        <p role="status" className="mt-4 text-muted-foreground">Vérification de votre connexion…</p>
      )}
    </main>
  );
}
