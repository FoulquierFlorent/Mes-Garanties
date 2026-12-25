import { clearPushAfterLogout } from "@/lib/native-push";
import {
  appleProviderRefreshToken,
  rememberAppleProviderRefreshToken,
} from "@/lib/apple-provider-session";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { deleteMyAccount } from "@/lib/account-deletion.functions";
import { DELETE_CONFIRMATION_WORD, hasAppleIdentity } from "@/lib/account-deletion";
import { signInWithOAuthProvider } from "@/lib/mobile-auth";

export function DeleteAccount({ sharedItems }: { sharedItems: number }) {
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsAppleSignIn, setNeedsAppleSignIn] = useState(false);

  useEffect(() => {
    if (!open) return;
    let current = true;
    void supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (current)
          setNeedsAppleSignIn(
            !!session && hasAppleIdentity(session.user) && !appleProviderRefreshToken(session),
          );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [open]);
  const ok = word.trim().toUpperCase() === DELETE_CONFIRMATION_WORD;

  async function reconnectApple() {
    setWord("");
    setBusy(true);
    try {
      const current = (await supabase.auth.getSession()).data.session?.user.id;
      const result = await signInWithOAuthProvider("apple");
      if (result.cancelled || result.redirected) return;
      if (!current || result.error) throw new Error("apple_reconnect_failed");
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user.id !== current) {
        window.location.reload();
        return;
      }
      const refreshed = !!appleProviderRefreshToken(session);
      setNeedsAppleSignIn(!refreshed);
      if (!refreshed)
        toast.info(
          "Vous pouvez supprimer votre compte. Le retrait de l’accès Apple pourra se faire dans vos réglages.",
        );
    } catch {
      toast.error(
        "La reconnexion Apple n’a pas abouti. La suppression de votre compte reste disponible.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const appleToken = appleProviderRefreshToken(session);
      const res = await deleteMyAccount({
        data: { confirmation: word, ...(appleToken && { appleRefreshToken: appleToken }) },
      });
      if (!res.deleted) {
        toast.error(res.error ?? "Suppression impossible.");
        return;
      }
      rememberAppleProviderRefreshToken("");
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      await clearPushAfterLogout().catch(() => {});
      toast.success("Votre compte a été supprimé.");
      window.location.href = res.appleManualRevocation
        ? "/suppression-compte#retirer-acces-apple"
        : "/";
    } catch {
      toast.error("La suppression n’a pas pu aboutir. Réessayez plus tard.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h3 className="font-sans text-sm font-medium">Supprimer mon compte</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Suppression définitive de votre compte et de vos données personnelles.
      </p>
      <Dialog
        open={open}
        onOpenChange={(n) => {
          if (busy) return;
          setOpen(n);
          setWord("");
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" className="mt-3 h-auto min-h-11 max-w-full whitespace-normal border-destructive/50 py-2 text-center leading-snug text-destructive [overflow-wrap:anywhere]">
            Supprimer définitivement mon compte
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              Supprimer votre compte ?
            </DialogTitle>
            <DialogDescription>
              Cette action est définitive et ne peut pas être annulée.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-medium">Ce qui est effacé</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                <li>Votre compte, votre adresse e-mail et votre mot de passe</li>
                <li>Votre espace privé (lien familial, téléphone, adresse, notes…)</li>
                <li>Vos réglages d’alertes et votre place dans le foyer</li>
                <li>Vos objets personnels, avec leurs photos, tickets et factures</li>
              </ul>
            </div>
            <div>
              <p className="font-medium">Ce qui reste</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                <li>
                  {sharedItems > 0
                    ? `Vos ${sharedItems} objet${sharedItems > 1 ? "s" : ""} partagé${sharedItems > 1 ? "s" : ""} avec le foyer y restent`
                    : "Les objets partagés avec le foyer y restent"}
                  , avec leurs justificatifs, pour que les autres membres gardent leurs garanties.
                </li>
                <li>Si vous êtes seul dans votre foyer, il est supprimé avec tous ses objets.</li>
              </ul>
            </div>
            <div>
              <p className="font-medium">Votre abonnement</p>
              <p>
                La suppression du compte ne résilie pas votre abonnement. Pour arrêter le
                renouvellement, gérez-le dans la boutique où vous l’avez acheté.
              </p>
              <div className="mt-1 flex flex-wrap gap-3">
                <a
                  className="underline"
                  href="https://apps.apple.com/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                >
                  Gérer sur l’App Store
                </a>
                <a
                  className="underline"
                  href="https://play.google.com/store/account/subscriptions"
                  target="_blank"
                  rel="noreferrer"
                >
                  Gérer sur Google Play
                </a>
              </div>
            </div>
            {needsAppleSignIn && (
              <div>
                <p>
                  Pour retirer aussi l’accès Apple, vous pouvez vous reconnecter avec le même compte
                  Apple avant la suppression. Vous pouvez également supprimer le compte tout de
                  suite.
                </p>
                <Button
                  type="button"
                  className="mt-1 h-auto min-h-11 max-w-full whitespace-normal"
                  variant="outline"
                  size="sm"
                  onClick={reconnectApple}
                  disabled={busy}
                >
                  Se reconnecter avec Apple
                </Button>
              </div>
            )}
            <div className="space-y-1.5 pt-1">
              <Label htmlFor="delete-confirm">
                Tapez {DELETE_CONFIRMATION_WORD} pour confirmer
              </Label>
              <Input
                id="delete-confirm"
                autoComplete="off"
                value={word}
                onChange={(e) => setWord(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button variant="destructive" className="h-auto min-h-11 max-w-full whitespace-normal" disabled={!ok || busy} onClick={confirm}>
                {busy ? "Suppression…" : "Supprimer définitivement"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
