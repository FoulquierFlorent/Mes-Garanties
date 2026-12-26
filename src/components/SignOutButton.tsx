import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { isStagingOrigin } from "@/lib/staging-oauth-policy";
import { clearPushAfterLogout } from "@/lib/native-push";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function signOut() {
    if (pending) return;
    setPending(true);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      try {
        const { error } = await supabase.auth.signOut({ scope: "local" });
        if (error) throw error;
      } catch (error) {
        if (!isStagingOrigin(window.location.origin)) throw error;
        // A failed remote revocation can still remove the local session.
        const current = await supabase.auth.getSession();
        if (current.error || current.data.session !== null) throw error;
        toast.info(
          "Déconnexion effectuée sur cet appareil. Le serveur n’a pas confirmé la déconnexion.",
        );
      }
      await clearPushAfterLogout().catch(() => {});
      await navigate({ to: "/auth", replace: true });
      setOpen(false);
    } catch {
      toast.error("Déconnexion impossible. Veuillez réessayer.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) setOpen(value);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          variant={compact ? "ghost" : "outline"}
          size={compact ? "sm" : "default"}
          className={compact ? "hidden sm:inline-flex" : "mt-3 h-11"}
        >
          {!compact && <LogOut />} {compact ? "Déconnexion" : "Se déconnecter"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Se déconnecter de Mes Garanties ?</AlertDialogTitle>
          <AlertDialogDescription>
            Vos objets, factures et abonnements sont conservés. Vous pourrez vous reconnecter avec
            votre méthode habituelle.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Annuler</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              void signOut();
            }}
          >
            {pending ? "Déconnexion…" : "Se déconnecter"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
