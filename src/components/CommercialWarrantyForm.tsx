import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CommercialWarrantyTermEditor } from "@/components/CommercialWarrantyTermEditor";
import { OPTIONAL_WARRANTY_KEYS, readCommercialTerm, type CommercialKey, type CommercialTerm } from "@/lib/commercial-warranty";
import { type CommercialChanges, buildCommercialPatch, type CommercialPatch } from "@/lib/commercial-warranty-save";
import { WARRANTY_LABELS, type WarrantyItem } from "@/lib/warranty";

/** Candidate shared creation/edit form. Parent owns persistence and revision.
 * No database access; mount under a stable item/revision key in future. */
export function CommercialWarrantyForm({ item, onConfirm }: { item: WarrantyItem; onConfirm: (patch: CommercialPatch, changes: CommercialChanges) => void }) {
  const [selected, setSelected] = useState<CommercialKey | null>(null);
  const [drafts, setDrafts] = useState<CommercialChanges>({});
  const [error,setError] = useState("");
  const [review,setReview] = useState(false);
  function confirmTerm(term: CommercialTerm) {
    if(!selected) return;
    setDrafts(prev=>({...prev,[selected]:term}));
    setSelected(null); setReview(false); setError("");
  }
  const state = selected ? readCommercialTerm(item,selected) : null;
  const ownDraft = (key: CommercialKey) => Object.prototype.hasOwnProperty.call(drafts,key) ? drafts[key] : undefined;
  const initial = selected ? ownDraft(selected) ?? (state?.state==="recorded"?state.term:null) : null;
  return <section aria-label="Garanties commerciales personnalisées" className="space-y-3">
    <p className="text-sm text-muted-foreground">Préparez vos garanties commerciales sans modifier la garantie légale. Les changements ne sont transmis qu'après confirmation.</p>
    {OPTIONAL_WARRANTY_KEYS.map(key=><div key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
      <span className="text-sm">{WARRANTY_LABELS[key]}{ownDraft(key) ? " · Modification préparée" : ""}</span>
      <Button type="button" variant="outline" aria-label={"Configurer "+WARRANTY_LABELS[key]} onClick={()=>{setSelected(key);setReview(false);setError("");}}>Configurer</Button>
      {ownDraft(key)&&<Button type="button" variant="ghost" aria-label={"Annuler "+WARRANTY_LABELS[key]} onClick={()=>{setDrafts(prev=>{const next={...prev};delete next[key];return next;});setSelected(null);setReview(false);}}>Annuler</Button>}
    </div>)}
    {selected&&<div className="space-y-2"><h3 className="font-medium">{WARRANTY_LABELS[selected]}</h3>
      <CommercialWarrantyTermEditor key={selected} initial={initial} suggestedStart={item.purchase_date} onConfirm={confirmTerm}/>
      <Button type="button" variant="outline" onClick={()=>setSelected(null)}>Fermer sans modifier</Button>
    </div>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {!selected&&Object.keys(drafts).length>0&&!review&&<Button type="button" onClick={()=>setReview(true)}>Vérifier les modifications</Button>}
    {review&&<div role="group" aria-label="Confirmer les modifications" className="space-y-2 rounded-md border p-3">
      <p>{Object.keys(drafts).length} garantie(s) à modifier. Les contrats et autres informations doivent être conservés.</p>
      <Button type="button" variant="outline" onClick={()=>setReview(false)}>Revenir aux modifications</Button>
      <Button type="button" onClick={()=>{try{onConfirm(buildCommercialPatch(item.warranty_details,drafts),drafts);setReview(false);}catch{setError("Les informations existantes doivent être vérifiées. Aucune modification transmise.");}}}>Confirmer les garanties</Button>
    </div>}
  </section>;
}
