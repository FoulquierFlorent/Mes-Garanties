import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useRef, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { signInWithOAuthProvider, type OAuthProvider } from "@/lib/mobile-auth";
import { isStagingOrigin } from "@/lib/staging-oauth-policy";
import { parisConfigured, parisEnabled } from "@/lib/paris-auth";
import { isIosNative, isAndroidNative } from "@/lib/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion — Mes garanties" },
      { name: "description", content: "Connectez-vous ou créez votre compte Mes garanties." },
      { property: "og:title", content: "Connexion — Mes garanties" },
      {
        property: "og:description",
        content: "Connectez-vous ou créez votre compte Mes garanties.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function PasswordInput({
  fieldName,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "ref"> & { fieldName: string }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className="pr-12 [&::-ms-reveal]:hidden"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        type="button"
        disabled={props.disabled}
        aria-controls={props.id}
        aria-label={`${visible ? "Masquer" : "Afficher"} ${fieldName}`}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setVisible((previous) => !previous)}
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

function AuthPage() {
  const [mode, setMode] = useState<"in" | "up" | "forgot" | "recovery">("in");
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [environment, setEnvironment] = useState<"unknown" | "production" | "staging">("unknown");
  const [nativeIos, setNativeIos] = useState(false);
  const handlingWebReturn = useRef(false);
  const [offerLovableChoice, setOfferLovableChoice] = useState(false);
  const [choiceMessage, setChoiceMessage] = useState("");
  const openingChoice = useRef(false);
  const [paris, setParis] = useState(false);
  const canRegister = !parisConfigured() || import.meta.env["VITE_MG_PARIS_SIGNUPS"] === "true";
  const canUseGoogle = !parisConfigured() || import.meta.env["VITE_MG_PARIS_GOOGLE"] === "true";
  const showSocial = parisConfigured()
    ? paris
    : environment === "production" ||
      (environment === "staging" &&
        nativeIos &&
        import.meta.env["VITE_STAGING_OAUTH_ENABLED"] === "true");
  const navigate = useNavigate();

  useEffect(() => {
    setEnvironment(isStagingOrigin(window.location.origin) ? "staging" : "production");
    setNativeIos(isIosNative());
    const ready = parisEnabled(window.location.origin) && !isAndroidNative();
    setParis(ready);
    // A recovery marker prevents normal navigation, but is not proof of authorization.
    const recoveryLink = new URLSearchParams(window.location.search).get("recovery") === "1";
    if (
      ready &&
      !recoveryLink &&
      !isIosNative() &&
      new URLSearchParams(window.location.search).has("code")
    ) {
      if (handlingWebReturn.current) return;
      handlingWebReturn.current = true;
      setLoading(true);
      void import("@/lib/paris-login")
        .then((m) => m.finishParisWeb())
        .then((result) => {
          if (result.error) toast.error("Connexion interrompue. Réessayez depuis cet onglet.");
          else navigate({ to: "/calendrier", replace: true });
        })
        .catch(() => toast.error("Connexion impossible. Réessayez."))
        .finally(() => {
          handlingWebReturn.current = false;
          setLoading(false);
        });
      return;
    }
    let receivingRecovery = recoveryLink;
    let mounted = true;
    if (recoveryLink) setMode("recovery");
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session && mounted) {
        receivingRecovery = true;
        setRecoveryReady(true);
        setMode("recovery");
        setPassword("");
        setConfirmation("");
      }
      if (event === "SIGNED_OUT" && mounted) setRecoveryReady(false);
    });
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted && data.session && !receivingRecovery)
          navigate({ to: "/calendrier", replace: true });
      })
      .catch(() => {
        /* Keep sign-in available if the session cannot be read. */
      });
    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || (mode === "up" && !canRegister)) return;
    setLoading(true);
    try {
      const normalizedEmail = email.trim();
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: window.location.origin + "/auth?recovery=1",
        });
        if (error && (error.status === 429 || (error.status ?? 0) >= 500)) {
          toast.error("Envoi indisponible. Réessayez plus tard.");
          return;
        }
        toast.success(
          "Si un compte correspond à cette adresse, un e-mail de réinitialisation vous sera envoyé.",
        );
        return;
      }
      if (mode === "recovery") {
        if (!recoveryReady) {
          toast.error("Lien non valide ou expiré. Demandez un nouveau lien.");
          return;
        }
        if (password.length < 8 || password !== confirmation) {
          toast.error("Saisissez deux mots de passe identiques d’au moins 8 caractères.");
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) {
          toast.error(
            "Mot de passe non modifié. Vérifiez les conditions de sécurité ou demandez un nouveau lien.",
          );
          return;
        }
        setRecoveryReady(false);
        setPassword("");
        setConfirmation("");
        window.history.replaceState(null, "", "/auth");
        toast.success("Mot de passe modifié.");
        navigate({ to: "/calendrier", replace: true });
        return;
      }
      if (mode === "in") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (error || !data.session) {
          if (error?.code === "email_not_confirmed") {
            toast.error("Confirmez votre adresse e-mail avant de vous connecter.");
          } else if (error?.status === 0 || (error?.status ?? 0) >= 500) {
            toast.error("Service de connexion indisponible. Réessayez plus tard.");
          } else if (environment === "staging") {
            toast.error("Connexion impossible. Utilisez un compte créé pour la préproduction.");
          } else {
            toast.error("Identifiants incorrects ou compte non confirmé.");
          }
          return;
        }
        navigate({ to: "/calendrier", replace: true });
      } else {
        if (password.length < 8) {
          toast.error("Choisissez un mot de passe d’au moins 8 caractères.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: window.location.origin + "/calendrier" },
        });
        if (error) {
          toast.error("Inscription impossible. Vérifiez vos informations et réessayez.");
          return;
        }
        if (data.session) {
          navigate({ to: "/calendrier", replace: true });
          return;
        }
        toast.success("Vérifiez votre e-mail pour confirmer votre compte.");
      }
    } catch {
      toast.error("Service de connexion indisponible. Vérifiez votre connexion et réessayez.");
    } finally {
      setLoading(false);
    }
  }

  // The build 8 diagnostic let a returning user correct the account selected
  // by Lovable. Opening this fixed page must never start or complete app login.
  async function chooseLovableAccount() {
    if (
      openingChoice.current ||
      loading ||
      !offerLovableChoice ||
      mode !== "in" ||
      !nativeIos ||
      !isIosNative() ||
      !paris ||
      !parisEnabled(window.location.origin)
    )
      return;
    openingChoice.current = true;
    setLoading(true);
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url: "https://lovable.dev/", presentationStyle: "fullscreen" });
      setChoiceMessage(
        "De retour ici, touchez « Retrouver mon compte avec Lovable » pour réessayer.",
      );
    } catch {
      setChoiceMessage(
        "Ouverture impossible. Vérifiez votre compte sur lovable.dev dans Safari, puis réessayez ici.",
      );
    } finally {
      openingChoice.current = false;
      setLoading(false);
    }
  }

  async function oauth(p: OAuthProvider) {
    if ((p === "google" && !canUseGoogle) || (mode === "up" && !canRegister)) return;
    if (
      loading ||
      !showSocial ||
      (p === "lovable" && (!paris || mode !== "in")) ||
      mode === "forgot" ||
      mode === "recovery"
    )
      return;
    const allowChoice = p === "lovable" && paris && nativeIos;
    setOfferLovableChoice(false);
    setChoiceMessage("");
    setLoading(true);
    try {
      const r = await signInWithOAuthProvider(p);
      if (allowChoice && (r.cancelled || r.error)) setOfferLovableChoice(true);
      if (r.cancelled) return;
      if (r.error) {
        toast.error(
          r.error instanceof Error && r.error.message === "ios_update_required"
            ? "Installez la nouvelle version iOS pour utiliser cette connexion."
            : "Connexion impossible. Veuillez réessayer.",
        );
        return;
      }
      if (r.redirected) return;
      navigate({ to: "/calendrier", replace: true });
    } catch {
      if (allowChoice) setOfferLovableChoice(true);
      toast.error("Connexion impossible. Veuillez réessayer.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-sm px-5 py-20">
      <h1 className="text-4xl">
        {mode === "in"
          ? "Bon retour"
          : mode === "up"
            ? "Créer un compte"
            : mode === "forgot"
              ? "Mot de passe oublié"
              : "Nouveau mot de passe"}
      </h1>
      {environment === "staging" && (
        <p className="mt-4 text-sm text-muted-foreground" role="note">
          Version de test : utilisez uniquement un compte de préproduction et des données fictives.
          Votre compte habituel n’est pas automatiquement disponible ici.
        </p>
      )}
      <form onSubmit={submit} className="mt-8 space-y-4">
        {mode !== "recovery" && (
          <div className="space-y-1.5">
            <Label htmlFor="auth-email">E-mail</Label>
            <Input
              id="auth-email"
              disabled={loading}
              autoComplete="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        )}
        {mode === "recovery" && !recoveryReady && (
          <p role="status" className="text-sm text-muted-foreground">
            Ouvrez un lien de réinitialisation valide reçu par e-mail. Si le lien est expiré,
            demandez-en un nouveau.
          </p>
        )}
        {mode !== "forgot" && (mode !== "recovery" || recoveryReady) && (
          <div className="space-y-1.5">
            <Label htmlFor="auth-password">Mot de passe</Label>
            <PasswordInput
              key={mode}
              fieldName="le mot de passe"
              id="auth-password"
              disabled={loading}
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              required
              minLength={mode === "in" ? undefined : 8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
        {mode === "recovery" && recoveryReady && (
          <div className="space-y-1.5">
            <Label htmlFor="auth-confirmation">Confirmer le mot de passe</Label>
            <PasswordInput
              fieldName="la confirmation du mot de passe"
              id="auth-confirmation"
              disabled={loading}
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </div>
        )}
        <Button className="w-full" disabled={loading || (mode === "recovery" && !recoveryReady)}>
          {mode === "in"
            ? "Se connecter"
            : mode === "up"
              ? "S'inscrire"
              : mode === "forgot"
                ? "Envoyer un lien de réinitialisation"
                : "Enregistrer le nouveau mot de passe"}
        </Button>
      </form>
      {mode === "in" && (
        <button
          type="button"
          className="mt-3 w-full text-sm text-muted-foreground hover:text-foreground"
          disabled={loading}
          onClick={() => {
            setPassword("");
            setMode("forgot");
          }}
        >
          Mot de passe oublié ?
        </button>
      )}
      {showSocial && (mode === "in" || mode === "up") && (
        <>
          <div className="my-6 text-center text-xs text-muted-foreground">ou</div>
          <div className="space-y-2">
            <button
              type="button"
              aria-label="Continuer avec Apple"
              disabled={loading}
              className="flex h-11 w-full items-center justify-center gap-3 rounded-md bg-black px-4 text-sm font-medium text-white disabled:opacity-50"
              onClick={() => oauth("apple")}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 170 170"
                className="h-[18px] w-[18px] fill-current"
              >
                <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.13-1.9-14.34-6.08-3.69-3.03-7.61-7.82-11.77-14.37-5.93-9.22-10.72-19.93-14.38-32.14-3.66-12.22-5.49-23.86-5.49-34.93 0-12.88 3.24-23.51 9.71-31.88 6.48-8.37 14.53-12.69 24.16-12.95 4.7 0 10.17 1.46 16.43 4.35 6.26 2.9 10.29 4.38 12.08 4.44 1.34 0 5.83-1.72 13.47-5.15 7.64-3.43 14.08-4.86 19.33-4.3 14.28 1.15 25.02 6.79 32.22 16.92-12.78 7.75-19.06 18.61-18.84 32.58.22 10.88 4.08 19.94 11.58 27.18 5.26 5.02 11.4 8.33 18.42 9.93-1.48 4.53-3.1 8.85-4.88 12.97zM119.22 31.01c0 8.49-3.1 16.42-9.28 23.76-7.47 8.71-16.5 13.73-26.29 12.94-.13-1.01-.2-2.08-.2-3.22 0-8.15 3.55-16.87 10.65-24.91 3.39-3.88 7.7-7.11 12.94-9.69 5.24-2.58 10.19-4.01 14.84-4.29.23 1.85.34 3.65.34 5.41z" />
              </svg>
              <span>Continuer avec Apple</span>
            </button>
            {canUseGoogle && (
              <button
                type="button"
                disabled={loading}
                onClick={() => oauth("google")}
                className="flex h-11 w-full items-center justify-center gap-3 rounded-md border border-[#747775] bg-white px-4 text-sm font-medium text-[#1f1f1f] disabled:opacity-50"
                style={{ fontFamily: "Roboto, Arial, sans-serif" }}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                Continuer avec Google
              </button>
            )}
            {paris && mode === "in" && (
              <button
                type="button"
                disabled={loading}
                onClick={() => oauth("lovable")}
                className="flex min-h-11 w-full items-center justify-center rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                Retrouver mon compte avec Lovable
              </button>
            )}
            {paris && mode === "in" && nativeIos && offerLovableChoice && (
              <div className="text-center text-sm">
                <p role="status">
                  {choiceMessage ||
                    "Le mauvais compte s’affiche ? Vérifiez votre compte sur Lovable, puis fermez la fenêtre pour revenir ici."}
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={chooseLovableAccount}
                  className="min-h-11 px-2 font-medium underline underline-offset-4"
                >
                  Choisir mon compte Lovable
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {(mode !== "in" || canRegister) && (
        <button
          type="button"
          disabled={loading}
          className="mt-6 w-full text-sm text-muted-foreground hover:text-foreground"
          onClick={() => {
            setPassword("");
            setConfirmation("");
            if (mode === "recovery") {
              setRecoveryReady(false);
              setMode("forgot");
              return;
            }
            setMode(mode === "in" ? "up" : "in");
          }}
        >
          {mode === "in"
            ? "Pas de compte ? S'inscrire"
            : mode === "recovery"
              ? "Demander un nouveau lien"
              : "Retour à la connexion"}
        </button>
      )}
      {mode === "in" && !canRegister && (
        <p className="mt-6 text-center text-sm text-muted-foreground">
          La connexion est réservée aux comptes existants.
        </p>
      )}
    </main>
  );
}
