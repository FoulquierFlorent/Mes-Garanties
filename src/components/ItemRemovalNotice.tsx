import { useRef, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { isItemRemoved, requestItemRemoval, supportsItemRemoval, type ItemRemovalState } from "@/lib/item-removal";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";

type Props = { name: string; item?: ItemRemovalState; actorId?: string | null; onChanged?: () => Promise<void> };

/** Preserve the old non-destructive notice on a server without the candidate schema. */
export function ItemRemovalNotice({ name, item, actorId, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const snapshot = useRef<{ item: ItemRemovalState; actorId: string; remove: boolean } | null>(null);
  const working = useRef(false);
  const available = !!item && !!actorId && !!onChanged && supportsItemRemoval(item);
  const restoring = !!item && isItemRemoved(item);
  const label = restoring ? "Restaurer la fiche" : available ? "Retirer la fiche" : "Suppression de la fiche";
  function changeOpen(next: boolean) {
    if (working.current) return;
    if (next) {
      setUncertain(false);
      snapshot.current = available && item && actorId ? { item: { ...item }, actorId, remove: !restoring } : null;
    } else snapshot.current = null;
    setOpen(next);
  }
  async function confirm() {
    const expected = snapshot.current;
    if (!expected || working.current || uncertain || !onChanged) return;
    if (expected.actorId !== actorId || !item || item.id !== expected.item.id ||
        item.removal_revision !== expected.item.removal_revision || item.user_id !== expected.item.user_id ||
        item.household_id !== expected.item.household_id || item.removed_at !== expected.item.removed_at) {
      setUncertain(true);
      try { await onChanged(); } catch { /* No success or retry on a stale view. */ }
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      await requestItemRemoval(supabase, expected.item, expected.actorId, expected.remove);
      await onChanged();
      toast.success(expected.remove ? "Fiche retirée, justificatifs conservés" : "Fiche restaurée");
      snapshot.current = null;
      setOpen(false);
    } catch {
      setUncertain(true);
      try { await onChanged(); } catch { /* Do not repeat an unconfirmed mutation. */ }
    } finally { working.current = false; setBusy(false); }
  }
  return <AlertDialog open={open} onOpenChange={changeOpen}>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon" aria-label={label} title={available ? label : "Suppression temporairement indisponible"}>{restoring ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      {available ? <>
        <AlertDialogHeader>
          <AlertDialogTitle>{restoring ? "Restaurer cette fiche ?" : "Retirer cette fiche ?"}</AlertDialogTitle>
          <AlertDialogDescription>{restoring ? `La fiche « ${name} » reviendra dans vos objets, avec ses garanties et son historique.` : `La fiche « ${name} » sera placée dans la corbeille, sans effacer ses factures, ses photos ou son historique. Elle peut être restaurée. Tant qu’elle est conservée, elle compte dans le quota de la formule gratuite.`}</AlertDialogDescription>
        </AlertDialogHeader>
        {uncertain && <p role="alert" className="text-sm text-destructive">Le résultat n’a pas pu être confirmé. Fermez cette fenêtre et actualisez la liste avant toute nouvelle action.</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>{uncertain ? "Fermer" : "Annuler"}</AlertDialogCancel><Button type="button" disabled={busy || uncertain} onClick={() => void confirm()}>{busy ? "Vérification…" : restoring ? "Restaurer" : "Retirer"}</Button></AlertDialogFooter>
      </> : <>
        <AlertDialogHeader>
          <AlertDialogTitle>Suppression temporairement indisponible</AlertDialogTitle>
          <AlertDialogDescription>La fiche « {name} » est conservée pour éviter de perdre l’accès à un justificatif qui pourrait être en cours d’ajout depuis un autre appareil. Vos documents restent accessibles. Aucune suppression ni mise à la corbeille n’a été effectuée.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogAction>Fermer</AlertDialogAction></AlertDialogFooter>
      </>}
    </AlertDialogContent>
  </AlertDialog>;
}
