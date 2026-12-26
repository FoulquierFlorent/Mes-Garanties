import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "./ui/button";

export function AccountMethods({
  ownerId,
}: {
  ownerId: string | null | undefined;
}) {
  const [user, setUser] = useState<User | null>();
  const [state, setState] = useState<"idle" | "pending" | "sent" | "failed">(
    "idle",
  );
  useEffect(() => {
    let active = true;
    if (!ownerId) return;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (active)
          setUser(!error && data.user?.id === ownerId ? data.user : null);
      } catch {
        if (active) setUser(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [ownerId]);
  if (!ownerId || user === undefined) return null;
  if (!user || user.id !== ownerId)
    return (
      <p role="status">
        Impossible de vérifier vos méthodes de connexion. Actualisez la page.
      </p>
    );
  const email = user.email;
  const known =
    Array.isArray(user.identities) &&
    !!user.identities.length &&
    user.identities.every((i) => i.user_id === ownerId);
  const linked = (provider: string) =>
    user.identities?.some(
      (i) => i.provider === provider && i.user_id === ownerId,
    );
  async function requestPassword() {
    if (state === "pending" || state === "sent" || !email || !ownerId) return;
    setState("pending");
    try {
      const { data, error } = await supabase.auth.getUser();
      if (
        error ||
        data.user?.id !== ownerId ||
        !data.user.email_confirmed_at ||
        data.user.email !== email
      ) {
        setUser(null);
        return;
      }
      const result = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + "/auth?recovery=1",
      });
      setState(result.error ? "failed" : "sent");
    } catch {
      setState("failed");
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h3 className="text-xl">Mes méthodes de connexion</h3>
      <p className="break-all">
        <strong>E-mail</strong> ·{" "}
        {email
          ? user.email_confirmed_at
            ? "Adresse confirmée"
            : "Adresse à confirmer"
          : "Adresse indisponible"}
        <br />
        {email}
      </p>
      {email && user.email_confirmed_at && (
        <Button
          type="button"
          variant="outline"
          className="h-auto max-w-full whitespace-normal"
          disabled={state === "pending" || state === "sent"}
          onClick={requestPassword}
        >
          Recevoir un lien pour définir mon mot de passe
        </Button>
      )}
      <p role="status">
        {state === "sent"
          ? "Consultez votre messagerie pour choisir votre mot de passe."
          : state === "failed"
            ? "Envoi impossible. Réessayez dans quelques minutes."
            : state === "pending"
              ? "Envoi en cours…"
              : ""}
      </p>
      <dl>
        {(["Apple", "Google"] as const).map((name) => (
          <div
            key={name}
            className="flex flex-wrap justify-between gap-2 border-t py-3"
          >
            <dt className="font-semibold">{name}</dt>
            <dd>
              {!known
                ? "Statut indisponible"
                : linked(name.toLowerCase())
                  ? "Associé"
                  : "Non associé"}
            </dd>
          </div>
        ))}
      </dl>
      {(!known || !linked("apple") || !linked("google")) && (
        <p className="text-muted-foreground">
          Pour retrouver vos objets, gardez votre méthode habituelle. Une
          adresse différente, notamment si vous masquez votre e-mail avec Apple,
          peut ouvrir un autre compte. Les comptes existants restent séparés.
        </p>
      )}
    </section>
  );
}
