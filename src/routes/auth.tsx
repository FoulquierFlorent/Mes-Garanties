import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { signInWithOAuthProvider, type OAuthProvider } from "@/lib/mobile-auth";
import { isStagingOrigin } from "@/lib/staging-oauth-policy";
import { isIosNative } from "@/lib/platform";
import "@lovable.dev/cloud-auth-js/styles.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion — Mes garanties" },
      { name: "description", content: "Connectez-vous ou créez votre compte Mes garanties." },
      { property: "og:title", content: "Connexion — Mes garanties" },
      { property: "og:description", content: "Connectez-vous ou créez votre compte Mes garanties." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [environment, setEnvironment] = useState<"unknown" | "production" | "staging">("unknown");
  const [nativeIos, setNativeIos] = useState(false);
  const [appleImageFailed, setAppleImageFailed] = useState(false);
  const [googleImageFailed, setGoogleImageFailed] = useState(false);
  const showSocial = environment === "production" ||
    (environment === "staging" && nativeIos && import.meta.env.VITE_STAGING_OAUTH_ENABLED === "true");
  const navigate = useNavigate();

  useEffect(() => {
    setEnvironment(isStagingOrigin(window.location.origin) ? "staging" : "production");
    setNativeIos(isIosNative());
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/calendrier", replace: true });
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      const normalizedEmail = email.trim();
      if (mode === "in") {
        const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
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
        const { data, error } = await supabase.auth.signUp({ email: normalizedEmail, password, options: { emailRedirectTo: window.location.origin + "/calendrier" } });
        if (error) { toast.error("Inscription impossible. Vérifiez vos informations et réessayez."); return; }
        if (data.session) { navigate({ to: "/calendrier", replace: true }); return; }
        toast.success("Vérifiez votre e-mail pour confirmer votre compte.");
      }
    } catch {
      toast.error("Service de connexion indisponible. Vérifiez votre connexion et réessayez.");
    } finally {
      setLoading(false);
    }
  }

  async function oauth(p: OAuthProvider) {
    if (loading || !showSocial || p === "lovable") return;
    setLoading(true);
    try {
      const r = await signInWithOAuthProvider(p);
      if (r.cancelled) return;
      if (r.error) {
        toast.error(r.error instanceof Error && r.error.message === "ios_update_required"
          ? "Installez la nouvelle version iOS pour utiliser cette connexion."
          : "Connexion impossible. Veuillez réessayer.");
        return;
      }
      if (r.redirected) return;
      navigate({ to: "/calendrier", replace: true });
    } catch {
      toast.error("Connexion impossible. Veuillez réessayer.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-sm px-5 py-20">
      <h1 className="text-4xl">{mode === "in" ? "Bon retour" : "Créer un compte"}</h1>
      {environment === "staging" && (
        <p className="mt-4 text-sm text-muted-foreground" role="note">
          Version de test : utilisez uniquement un compte de préproduction et des données fictives. Votre compte habituel n’est pas automatiquement disponible ici.
        </p>
      )}
      <form onSubmit={submit} className="mt-8 space-y-4">
        <div className="space-y-1.5"><Label htmlFor="auth-email">E-mail</Label><Input id="auth-email" autoComplete="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="auth-password">Mot de passe</Label><Input id="auth-password" autoComplete={mode === "in" ? "current-password" : "new-password"} type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <Button className="w-full" disabled={loading}>{mode === "in" ? "Se connecter" : "S'inscrire"}</Button>
      </form>
      {showSocial && <>
      <div className="my-6 text-center text-xs text-muted-foreground">ou</div>
      <div className="space-y-2">
        <button type="button" aria-label="Continuer avec Apple" disabled={loading}
          className="flex h-11 w-full items-center justify-center overflow-hidden rounded-md bg-black text-white disabled:opacity-50"
          onClick={() => oauth("apple")}>
          {appleImageFailed ? <span>Continuer avec Apple</span> : <img
            src="https://appleid.cdn-apple.com/appleid/button?height=44&width=300&color=black&border=false&type=continue&border_radius=6&scale=2&locale=fr_FR"
            referrerPolicy="no-referrer" alt="" aria-hidden="true" className="h-full max-w-full object-contain"
            onError={() => setAppleImageFailed(true)} />}
        </button>
        <button type="button" disabled={loading} onClick={() => oauth("google")}
          className="flex h-11 w-full items-center justify-center gap-3 rounded-md border border-[#747775] bg-white px-4 text-sm font-medium text-[#1f1f1f] disabled:opacity-50"
          style={{ fontFamily: "Roboto, Arial, sans-serif" }}>
          {!googleImageFailed && <img src="https://developers.google.com/static/identity/images/g-logo.png?hl=fr" referrerPolicy="no-referrer" alt="" aria-hidden="true" className="h-[18px] w-[18px] object-contain" onError={() => setGoogleImageFailed(true)} />}
          Continuer avec Google
        </button>
      </div>
      </>}
      <button className="mt-6 w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? "Pas de compte ? S'inscrire" : "Déjà inscrit ? Se connecter"}
      </button>
    </main>
  );
}
