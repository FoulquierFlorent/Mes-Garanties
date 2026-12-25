import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteItemWithFiles } from "@/lib/item-deletion";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function DeleteItem({ id, name, shared }: { id: string; name: string; shared: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const qc = useQueryClient();

  async function confirm() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await deleteItemWithFiles({ data: { itemId: id, confirmed: true } });
      if (!result.deleted) throw new Error("item_delete_unconfirmed");
      if (result.fileCleanupWarning)
        toast.warning(
          "Fiche supprimée. Le nettoyage des fichiers reste à vérifier avec le support.",
        );
      else toast.success("Objet et fichiers associés supprimés.");
      for (const key of ["receipts", "item-thumbnail", "item-photos", "item-photo-names"]) {
        qc.removeQueries({ queryKey: [key, id] });
      }
      void qc.invalidateQueries({ queryKey: ["maintenance"] });
    } catch {
      toast.error("Suppression non confirmée. Vérifiez la liste avant de réessayer.");
    } finally {
      lock.current = false;
      setBusy(false);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["items"] });
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!lock.current) setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          className="shrink-0"
          variant="ghost"
          size="icon"
          aria-label={`Supprimer « ${name} »`}
        >
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg p-4 sm:p-6">
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            Supprimer « {name} » ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Cette action est définitive. La fiche, ses justificatifs, ses photos et son historique
            d’entretien seront supprimés{shared ? " pour tous les membres du foyer" : ""}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="min-w-0">
          <AlertDialogCancel className="min-h-11" disabled={busy}>
            Annuler
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-auto min-h-11 min-w-0 whitespace-normal bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {busy ? "Suppression…" : "Supprimer définitivement"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
