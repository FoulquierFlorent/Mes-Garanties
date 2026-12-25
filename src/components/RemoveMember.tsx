import { useState } from "react";
import { UserMinus } from "lucide-react";
import { toast } from "sonner";
import { removeHouseholdMembership } from "@/lib/items";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

export function RemoveMember({ householdId, userId, name, onSettled }: { householdId: string; userId: string; name: string; onSettled: () => void }) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await removeHouseholdMembership(householdId, userId);
      toast.success(`${name} a été retiré du foyer.`);
    } catch {
      toast.error("Retrait non confirmé. Vérifiez la liste des membres.");
    } finally {
      setBusy(false);
      onSettled();
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={busy} className="min-h-11 shrink-0 text-muted-foreground"><UserMinus />Retirer</Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[85dvh] overflow-y-auto [overflow-wrap:anywhere]">
        <AlertDialogHeader>
          <AlertDialogTitle>Retirer {name} du foyer ?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>Cette personne perdra l’accès aux objets, garanties, justificatifs et au calendrier partagés par les autres membres.</p>
              <p>Le code du foyer changera et les invitations en attente de cette personne seront annulées.</p>
              <p>Les objets qu’elle a ajoutés restent dans le foyer et conservent son prénom. Cette action ne supprime ni son compte ni ces objets.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction className="h-auto min-h-11 whitespace-normal" disabled={busy} onClick={remove}>{busy ? "Retrait…" : "Confirmer le retrait"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
