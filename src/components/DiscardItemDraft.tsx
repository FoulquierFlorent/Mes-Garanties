import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export function DiscardItemDraft({ open, saved, onCancel, onDiscard }: {
  open: boolean; saved: boolean; onCancel: () => void; onDiscard: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={next => { if (!next) onCancel(); }}>
      <AlertDialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-[26rem] grid-cols-1 overflow-y-auto rounded-lg p-4 [overflow-wrap:anywhere] sm:p-6">
        <AlertDialogHeader>
          <AlertDialogTitle>{saved ? "Quitter l’ajout de fichiers ?" : "Abandonner la saisie ?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {saved
              ? "La fiche est enregistrée. Les fichiers en attente devront être ajoutés depuis la fiche."
              : "Les informations et fichiers de cet objet qui n’ont pas encore été enregistrés seront perdus."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-wrap gap-2 sm:space-x-0">
          <AlertDialogCancel className="h-auto min-h-11 whitespace-normal">Continuer la saisie</AlertDialogCancel>
          <AlertDialogAction className="h-auto min-h-11 whitespace-normal" onClick={onDiscard}>{saved ? "Quitter" : "Abandonner"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
