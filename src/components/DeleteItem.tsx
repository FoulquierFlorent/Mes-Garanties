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

export function DeleteItem({
  itemId,
  name,
  shared,
}: {
  itemId: string;
  name: string;
  shared: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const qc = useQueryClient();

  async function confirm() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const result = await deleteItemWithFiles({ data: { itemId, confirmed: true } });
      if (!result.deleted) {
        toast.error("Suppression non confirmée. Vérifiez la liste avant de réessayer.");
        return;
      }
      if (result.fileCleanupWarning) {
        toast.warning(
          "Fiche supprimée. Le nettoyage de certains fichiers reste à vérifier avec le support.",
        );
      } else {
        toast.success("Objet et fichiers associés supprimés.");
      }
      for (const key of ["receipts", "item-thumbnail", "item-photos", "item-photo-names"]) {
        qc.removeQueries({ queryKey: [key, itemId] });
      }
      void qc.invalidateQueries({ queryKey: ["maintenance"] });
    } catch {
      toast.error("Suppression non confirmée. Vérifiez la liste avant de réessayer.");
    } finally {
      running.current = false;
      setBusy(false);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["items"] });
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!running.current) setOpen(value);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Supprimer « ${name} »`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[85dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            Supprimer « {name} » ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Cette action est définitive. La fiche, ses factures, photos et interventions seront
            supprimées
            {shared ? " pour tous les membres du foyer" : ""}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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
