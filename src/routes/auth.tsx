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
  const [mode, setMode] = useState<"in" | "up" | "forgot" | "recovery">("in");
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [confirmation, setConfirmation] = useState("");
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
    // A recovery marker prevents normal navigation, but is not proof of authorization.
    const recoveryLink = new URLSearchParams(window.location.search).get("recovery") === "1";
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
    supabase.auth.getSession().then(({ data }) => {
      if (mounted && data.session && !receivingRecovery) navigate({ to: "/calendrier", replace: true });
    }).catch(() => { /* Keep sign-in available if the session cannot be read. */ });
    return () => { mounted = false; subscription.subscription.unsubscribe(); };
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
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
        toast.success("Si un compte correspond à cette adresse, un e-mail de réinitialisation vous sera envoyé.");
        return;
      }
      if (mode === "recovery") {
        if (!recoveryReady) { toast.error("Lien non valide ou expiré. Demandez un nouveau lien."); return; }
        if (password.length < 8 || password !== confirmation) { toast.error("Saisissez deux mots de passe identiques d’au moins 8 caractères."); return; }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) { toast.error("Mot de passe non modifié. Vérifiez les conditions de sécurité ou demandez un nouveau lien."); return; }
        setRecoveryReady(false);
        setPassword("");
        setConfirmation("");
        window.history.replaceState(null, "", "/auth");
        toast.success("Mot de passe modifié.");
        navigate({ to: "/calendrier", replace: true });
        return;
      }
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
    if (loading || !showSocial || p === "lovable" || mode === "forgot" || mode === "recovery") return;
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
      <h1 className="text-4xl">{mode === "in" ? "Bon retour" : mode === "up" ? "Créer un compte" : mode === "forgot" ? "Mot de passe oublié" : "Nouveau mot de passe"}</h1>
      {environment === "staging" && (
        <p className="mt-4 text-sm text-muted-foreground" role="note">
          Version de test : utilisez uniquement un compte de préproduction et des données fictives. Votre compte habituel n’est pas automatiquement disponible ici.
        </p>
      )}
      <form onSubmit={submit} className="mt-8 space-y-4">
        {mode !== "recovery" && <div className="space-y-1.5"><Label htmlFor="auth-email">E-mail</Label><Input id="auth-email" autoComplete="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>}
        {mode === "recovery" && !recoveryReady && <p role="status" className="text-sm text-muted-foreground">Ouvrez un lien de réinitialisation valide reçu par e-mail. Si le lien est expiré, demandez-en un nouveau.</p>}
        {mode !== "forgot" && (mode !== "recovery" || recoveryReady) && <div className="space-y-1.5"><Label htmlFor="auth-password">Mot de passe</Label><Input id="auth-password" autoComplete={mode === "in" ? "current-password" : "new-password"} type="password" required minLength={mode === "recovery" ? 8 : 6} value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
        {mode === "recovery" && recoveryReady && <div className="space-y-1.5"><Label htmlFor="auth-confirmation">Confirmer le mot de passe</Label><Input id="auth-confirmation" autoComplete="new-password" type="password" required minLength={8} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></div>}
        <Button className="w-full" disabled={loading || (mode === "recovery" && !recoveryReady)}>{mode === "in" ? "Se connecter" : mode === "up" ? "S'inscrire" : mode === "forgot" ? "Envoyer un lien de réinitialisation" : "Enregistrer le nouveau mot de passe"}</Button>
      </form>
      {mode === "in" && <button type="button" className="mt-3 w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => { setPassword(""); setMode("forgot"); }}>Mot de passe oublié ?</button>}
      {showSocial && (mode === "in" || mode === "up") && <>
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
      <button type="button" disabled={loading} className="mt-6 w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => {
        setPassword(""); setConfirmation("");
        if (mode === "recovery") { setRecoveryReady(false); setMode("forgot"); return; }
        setMode(mode === "in" ? "up" : "in");
      }}>
        {mode === "in" ? "Pas de compte ? S'inscrire" : mode === "recovery" ? "Demander un nouveau lien" : "Retour à la connexion"}
      </button>
    </main>
  );
}
