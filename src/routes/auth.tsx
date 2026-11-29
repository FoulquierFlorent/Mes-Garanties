import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { signInWithOAuthProvider, type OAuthProvider } from "@/lib/mobile-auth";
import appleSignInLogo from "@/assets/brand/apple-sign-in-white.svg.asset.json";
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
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/calendrier", replace: true });
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setLoading(false);
      if (error) { toast.error("Identifiants incorrects"); return; }
      navigate({ to: "/calendrier" });
    } else {
      const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + "/calendrier" } });
      setLoading(false);
      if (error) { toast.error(error.message); return; }
      toast.success("Vérifiez votre e-mail pour confirmer votre compte.");
    }
  }

  async function oauth(p: OAuthProvider) {
    if (loading) return;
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
      <form onSubmit={submit} className="mt-8 space-y-4">
        <div className="space-y-1.5"><Label>E-mail</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="space-y-1.5"><Label>Mot de passe</Label><Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <Button className="w-full" disabled={loading}>{mode === "in" ? "Se connecter" : "S'inscrire"}</Button>
      </form>
      <div className="my-6 text-center text-xs text-muted-foreground">ou</div>
      <div className="space-y-2">
        <Button
          type="button"
          variant="outline"
          className="apple-sign-in-button oauth-provider-button"
          disabled={loading}
          onClick={() => oauth("apple")}
        >
          <img src={appleSignInLogo.url} alt="" aria-hidden="true" />
          <span>Continue with Apple</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className="oauth-provider-button"
          disabled={loading}
          onClick={() => oauth("google")}
        >
          Continue with Google
        </Button>
        <button
          type="button"
          className="lovable-auth-button lovable-auth-button--full-width oauth-provider-button"
          disabled={loading}
          onClick={() => oauth("lovable")}
        >
          Continue with Lovable
        </button>
      </div>
      <button className="mt-6 w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? "Pas de compte ? S'inscrire" : "Déjà inscrit ? Se connecter"}
      </button>
    </main>
  );
}
