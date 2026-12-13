import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { commercialDraft, commercialExpiry, termFromDraft, type CommercialDraft, type CommercialTerm } from "@/lib/commercial-warranty";

/** Candidate editor only. It submits a validated draft to the caller, not
 * a database write; deliberately not mounted in any live route. */
export function CommercialWarrantyTermEditor({ initial, suggestedStart, onConfirm }: {
  initial: CommercialTerm | null; suggestedStart: string; onConfirm: (term: CommercialTerm) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<CommercialDraft>(() => commercialDraft(initial, suggestedStart));
  const [error, setError] = useState("");
  const patch = (change: Partial<CommercialDraft>) => { setDraft(d => ({ ...d, ...change })); setError(""); };
  const term = termFromDraft(draft);
  const end = term ? commercialExpiry(term) : null;
  return <section className="space-y-3 rounded-lg border p-3" aria-label="Durée de garantie commerciale">
    <p className="text-sm text-muted-foreground">Renseignez les dates et conditions figurant sur votre contrat. Cette durée ne modifie pas la garantie légale de conformité.</p>
    <div className="space-y-1">
      <label htmlFor={id+"-mode"} className="text-sm font-medium">Type de durée</label>
      <select id={id+"-mode"} className="h-11 w-full rounded-md border bg-background px-2" value={draft.mode} onChange={e => patch({ mode: e.target.value as CommercialDraft["mode"], duration: "", endDate: "" })}>
        <option value="months">En mois</option><option value="years">En années</option><option value="date">Date de fin précise</option><option value="lifetime">À vie (selon contrat)</option><option value="unknown">Durée inconnue</option>
      </select>
    </div>
    <div className="space-y-1"><label htmlFor={id+"-start"} className="text-sm font-medium">Date de début{draft.mode === "unknown" ? " (facultative)" : ""}</label><Input id={id+"-start"} type="date" value={draft.startDate} onChange={e => patch({ startDate: e.target.value })} /></div>
    {(draft.mode === "months" || draft.mode === "years") && <div className="space-y-1">
      <label htmlFor={id+"-duration"} className="text-sm font-medium">{draft.mode === "months" ? "Nombre de mois" : "Nombre d'années"}</label>
      <Input id={id+"-duration"} type="number" min={1} max={draft.mode === "months" ? 1200 : 100} step={1} value={draft.duration} onChange={e => patch({ duration: e.target.value })} />
    </div>}
    {draft.mode === "date" && <div className="space-y-1"><label htmlFor={id+"-end"} className="text-sm font-medium">Date de fin</label><Input id={id+"-end"} type="date" min={draft.startDate || undefined} value={draft.endDate} onChange={e => patch({ endDate: e.target.value })} /></div>}
    {end && <p className="text-sm">Échéance prévue : {end.split("-").reverse().join("/")}</p>}
    {draft.mode === "lifetime" && <p className="text-sm text-muted-foreground">Garantie déclarée à vie : vérifiez la définition et les exclusions du contrat. Aucune date de fin automatique.</p>}
    {draft.mode === "unknown" && <p className="text-sm text-muted-foreground">À compléter. Aucune échéance ne sera déduite.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="button" className="min-h-11 w-full" onClick={() => {
      if (!term) { setError("Vérifiez la durée et les dates du contrat."); return; }
      setError(""); onConfirm(term);
    }}>Valider la durée</Button>
  </section>;
}
