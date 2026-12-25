import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { beginMethod, linked, stagingAccountEnabled } from "@/lib/staging-account";
import { stagingProviders } from "@/lib/staging-providers";
import { STAGING_ORIGIN, type StagingProvider } from "@/lib/staging-oauth-policy";
import { isNativeApp } from "@/lib/platform";
import { Button } from "./ui/button";

const labels = { apple: "Apple", google: "Google" };

export function StagingMethods() {
  const [user, setUser] = useState<User>();
  const [available, setAvailable] = useState<StagingProvider[]>([]);
  const [pending, setPending] = useState<StagingProvider>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!stagingAccountEnabled()) return;
    const controller = new AbortController();
    const refresh = () => {
      void supabase.auth
        .getUser()
        .then(({ data, error }) => {
          if (!controller.signal.aborted) setUser(error ? undefined : (data.user ?? undefined));
        })
        .catch(() => {
          if (!controller.signal.aborted) setUser(undefined);
        });
    };
    refresh();
    void stagingProviders(controller.signal).then((p) => {
      if (!controller.signal.aborted) setAvailable(p);
    });
    const restore = () => {
      setBusy(false);
      setPending(undefined);
      refresh();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  if (!stagingAccountEnabled() || !user) return null;
  const native = isNativeApp();
  async function enablePassword() {
    if (!user?.email || !user.email_confirmed_at || busy || !stagingAccountEnabled()) return;
    setBusy(true);
    setPending(undefined);
    try {
      const current = await supabase.auth.getUser();
      if (
        current.error ||
        current.data.user?.id !== user.id ||
        current.data.user.email !== user.email ||
        !current.data.user.email_confirmed_at
      )
        throw Error("changed");
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: STAGING_ORIGIN + "/auth?recovery=1",
      });
      if (error) throw error;
      setMessage(
        "Demande envoyée. Ouvrez le lien reçu par e-mail pour choisir votre mot de passe.",
      );
    } catch {
      setMessage("Envoi impossible. Vérifiez votre connexion ou réessayez plus tard.");
    } finally {
      setBusy(false);
    }
  }
  async function associate() {
    if (!user || !pending || busy) return;
    setBusy(true);
    try {
      await beginMethod(pending, user.id);
    } catch {
      setMessage("Association indisponible. Reconnectez-vous au compte à conserver et réessayez.");
      setBusy(false);
      setPending(undefined);
    }
  }
  return (
    <section className="my-4 space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h3 className="text-lg font-semibold">Mes méthodes de connexion</h3>
      <p>
        Associez vos accès depuis le compte qui contient vos objets. Deux comptes existants ne sont
        jamais fusionnés ici.
      </p>
      <div className="border-t pt-3">
        <strong>E-mail</strong> · {user.email_confirmed_at ? "Adresse confirmée" : "À confirmer"}
        <p className="break-all">{user.email}</p>
        {user.email && user.email_confirmed_at && !linked(user, "email") && (
          <div className="space-y-2">
            <p>
              Pour utiliser cette adresse avec un mot de passe, confirmez l’accès à votre boîte
              mail.
            </p>
            <Button
              type="button"
              disabled={busy}
              variant="outline"
              className="whitespace-normal h-auto min-h-11"
              onClick={enablePassword}
            >
              Envoyer un lien par e-mail
            </Button>
          </div>
        )}
      </div>
      {(["google", "apple"] as const).map((provider) => (
        <div
          key={provider}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
        >
          <strong>{labels[provider]}</strong>
          {linked(user, provider) ? (
            <span>Associé</span>
          ) : !available.includes(provider) ? (
            <span>Indisponible en test</span>
          ) : native ? (
            <span>À associer sur le site de test</span>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setMessage("");
                setPending(provider);
              }}
            >
              Associer {labels[provider]}
            </Button>
          )}
        </div>
      ))}
      {native && (
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            try {
              const { Browser } = await import("@capacitor/browser");
              await Browser.open({ url: STAGING_ORIGIN + "/auth" });
            } catch {
              setMessage("Ouvrez le site de préproduction dans votre navigateur.");
            }
          }}
        >
          Ouvrir le site de test
        </Button>
      )}
      {native && (
        <p>Connectez-vous avec votre méthode habituelle puis ouvrez Foyer → Mon compte.</p>
      )}
      {pending && (
        <div className="space-y-2 rounded-lg bg-muted p-3">
          <p>
            Autoriser {labels[pending]} à ouvrir le compte {user.email} et ses objets ? Utilisez
            uniquement votre propre compte {labels[pending]}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={associate}>
              Confirmer avec {labels[pending]}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setPending(undefined)}
            >
              Annuler
            </Button>
          </div>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
