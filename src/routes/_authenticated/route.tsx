import { toast } from "sonner";
import { isStagingOrigin } from "@/lib/staging-oauth-policy";
import { PushLifecycle } from "@/components/NativeReminders";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (
      typeof window !== "undefined" &&
      isStagingOrigin(window.location.origin) &&
      window.location.pathname === "/calendrier" &&
      (window.location.search || window.location.hash)
    ) {
      const { finishMethod } = await import("@/lib/staging-account");
      const result = await finishMethod();
      if (result === "cleanup-failed") {
        toast.error(
          "Fermeture de la session temporaire non confirmée. Vérifiez vos méthodes de connexion avant de réessayer.",
        );
        throw redirect({ to: "/foyer", replace: true });
      }
      if (result === "linked" || result === "link-failed") {
        if (result === "linked") toast.success("Méthode associée à votre compte.");
        else
          toast.error(
            "Association non confirmée. Si cette méthode appartient déjà à un autre compte, les comptes restent séparés.",
          );
        throw redirect({ to: "/foyer", replace: true });
      }
      if (result === "login-failed") {
        toast.error("Connexion non confirmée. Veuillez réessayer.");
        throw redirect({ to: "/auth", replace: true });
      }
      if (result === "signed-in") throw redirect({ to: "/calendrier", replace: true });
    }
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: () => (
    <>
      <PushLifecycle />
      <Outlet />
    </>
  ),
});
