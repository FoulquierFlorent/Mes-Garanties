import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

/** A deliberately non-destructive notice until server-backed trash is available. */
export function ItemRemovalNotice({ name }: { name: string }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon" aria-label="Suppression de la fiche" title="Suppression temporairement indisponible"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Suppression temporairement indisponible</AlertDialogTitle>
        <AlertDialogDescription>La fiche « {name} » est conservée pour éviter de perdre l’accès à un justificatif qui pourrait être en cours d’ajout depuis un autre appareil. Vos documents restent accessibles. Aucune suppression ni mise à la corbeille n’a été effectuée.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter><AlertDialogAction>Fermer</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
