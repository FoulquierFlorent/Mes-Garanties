import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { fmt, type Item } from "@/lib/items";
import { saveCheckedItem,itemEditMessage } from "@/lib/checked-item-edit";
import { isCivilDate } from "@/lib/commercial-warranty";
import { baseWarrantyEnd } from "@/lib/warranty";
import { adjustedLegalEnd, parseRepairs, partsWarrantyEnd, repairInputError, changeRepairHistory, repairHistoryNeedsReview, REPAIR_TYPES, type Repair, type RepairType } from "@/lib/repairs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function RepairsSection({ item }: { item: Item }) {
  const qc = useQueryClient();
  const repairs = parseRepairs(item.repairs);
  const empty: Repair = { id: "", type: "legal" };
  const [draft, setDraft] = useState<Repair | null>(null);
  const [snapshot,setSnapshot]=useState(item);
  function edit(value:Repair){if(!saving){setSnapshot(item);setDraft(value);}}
  const [saving, setSaving] = useState(false);
  const base = baseWarrantyEnd(item);
  const needsReview=repairHistoryNeedsReview(item.repairs);
  const adjusted = needsReview?null:adjustedLegalEnd(base, repairs);
  const set = (k: keyof Repair, v: string) => setDraft((d) => d && { ...d, [k]: k === "amount" || k === "partsWarrantyMonths" ? (v ? Number(v.replace(",", ".")) : undefined) : v || undefined });
  async function persist(previous:Item,change:Parameters<typeof changeRepairHistory>[1]){
    if(saving||previous.id!==item.id)return;
    setSaving(true);
    try{
      const next=changeRepairHistory(previous.repairs,change);
      await saveCheckedItem(previous,{repairs:next},["warranty_details","warranty_months","purchase_date"]);
      await qc.invalidateQueries({queryKey:["items"]});
      setDraft(null);
      toast.success("Historique mis à jour");
    }catch(error){toast.error(itemEditMessage(error));}
    finally{setSaving(false);}
  }
  function saveDraft(){
    if(!draft||saving)return;
    const error=repairInputError(draft);
    if(error){toast.error(error);return;}
    void persist(snapshot,draft.id?{kind:"edit",repair:draft}:{kind:"add",repair:{...draft,id:crypto.randomUUID()}});
  }
  const field = (k: keyof Repair, label: string, type = "date") => (
    <div><Label>{label}</Label><Input type={type} inputMode={type === "text" ? undefined : type === "number" ? "decimal" : undefined} value={(draft?.[k] as string | number | undefined) ?? ""} onChange={(e) => set(k, e.target.value)} /></div>
  );
  return (
    <div className="space-y-4">
      {needsReview&&<p role="status" className="text-sm text-muted-foreground">Historique à vérifier : certaines données anciennes ou incohérentes ne permettent pas de calculer une échéance fiable. Elles sont conservées.</p>}
      {base && adjusted && adjusted !== base && <p className="text-sm">Échéance légale estimée après intervention : <strong>{fmt(adjusted)}</strong> (au lieu du {fmt(base)}).</p>}
      {repairs.length === 0 && !draft && !needsReview && <p className="text-sm text-muted-foreground">Aucune intervention enregistrée.</p>}
      <ul className="space-y-2">
        {repairs.map((r,index) => (
          <li key={r.id+"-"+index} className="rounded-md border p-3 text-sm">
            <p className="font-medium">{REPAIR_TYPES[r.type]}</p>
            {r.problem && <p className="text-muted-foreground">{r.problem}</p>}
            <p className="text-muted-foreground">{[r.failureDate && (isCivilDate(r.failureDate)?`Panne ${fmt(r.failureDate)}`:"Date de panne à vérifier"), r.returnDate && (isCivilDate(r.returnDate)?`Restitué ${fmt(r.returnDate)}`:"Date de restitution à vérifier"), r.repairer, r.amount != null && `${r.amount} €`].filter(Boolean).join(" · ")}</p>
            {partsWarrantyEnd(r) && <p className="text-muted-foreground">Garantie de la réparation jusqu’au {fmt(partsWarrantyEnd(r)!)}</p>}
            <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" disabled={saving||!!draft} onClick={() => edit(r)}>Modifier</Button><Button size="sm" variant="ghost" disabled={saving||!!draft} onClick={() => confirm("Supprimer cette intervention ?") && void persist(item,{kind:"remove",id:r.id})}>Supprimer</Button></div>
          </li>
        ))}
      </ul>
      {draft ? (
        <div className="space-y-3 rounded-md border p-3">
          <div><Label>Type d’intervention</Label>
            <Select value={draft.type} onValueChange={(v) => setDraft({ ...draft, type: v as RepairType })}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(REPAIR_TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Description du problème</Label><Textarea value={draft.problem ?? ""} onChange={(e) => set("problem", e.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("failureDate", "Date de la panne")}{field("requestDate", "Date de demande de réparation")}
            {field("dropDate", "Date de dépôt")}{field("returnDate", draft.type === "replacement" ? "Date de livraison du remplacement" : "Date de restitution")}
            {field("repairer", "Réparateur", "text")}{field("amount", "Montant payé (€)", "number")}
            {draft.type === "paid" && field("partsWarrantyMonths", "Garantie de la réparation (mois)", "number")}
          </div>
          <p className="text-xs text-muted-foreground">Ajoutez la facture de réparation dans « Factures, tickets et résumé ». Une réparation payante ne prolonge pas automatiquement la garantie de l’appareil. Vérifiez le délai applicable à votre contrat ; un remplacement ne renouvelle pas systématiquement la garantie légale.</p>
          <div className="flex gap-2"><Button disabled={saving} onClick={saveDraft}>Enregistrer</Button><Button variant="ghost" disabled={saving} onClick={() => setDraft(null)}>Annuler</Button></div>
        </div>
      ) : <Button variant="outline" disabled={saving} onClick={() => edit(empty)}>Ajouter une intervention</Button>}
    </div>
  );
}
