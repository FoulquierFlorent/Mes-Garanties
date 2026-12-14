import {useEffect,useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {CommercialWarrantyForm} from "./CommercialWarrantyForm";
import {ItemHistoryPanel} from "./ItemHistoryPanel";
import {DocumentTrashPanel} from "./DocumentTrashPanel";
import {POSSESSION_LABELS,confirmedItemTrash,projectManagedSnapshot,saveManagedCommercial,validPossessionChange,verifyNextManagedSnapshot,
  type ManagedItemGateway,type ManagedItemSnapshot,type Possession} from "@/lib/managed-item";
import type {CommercialChanges} from "@/lib/commercial-warranty-save";

type Props={itemId:string;householdId:string|null;scopeKey:string;gateway:ManagedItemGateway;actorNames?:Readonly<Record<string,string>>};
const noNames:Readonly<Record<string,string>>={};
/** Existing warranty form, history and unified trash connected through one
 * scope-bound contract. No production route or service key in this component.
 * A caller may mount it only for an explicitly managed, verified item. */
export function ManagedItemPanel(props:Props){
  return <ManagedSession key={JSON.stringify([props.scopeKey,props.itemId,props.householdId])} {...props}/>;
}
function ManagedSession({itemId,householdId,scopeKey,gateway,actorNames=noNames}:Props){
  const [snapshot,setSnapshot]=useState<ManagedItemSnapshot|null>(null);
  const [busy,setBusy]=useState(true);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [section,setSection]=useState<"edit"|"history"|"trash">("edit");
  const [possession,setPossession]=useState<Possession>("unspecified");
  const [date,setDate]=useState("");
  const [confirm,setConfirm]=useState<"possession"|"trash"|null>(null);
  const operation=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  const current=(c:AbortController)=>mounted.current&&!c.signal.aborted&&operation.current===c;
  function show(next:ManagedItemSnapshot|null){
    setSnapshot(next);setPossession(next?.possession??"unspecified");setDate(next?.possessionDate??"");setConfirm(null);
  }
  async function load(){
    if(operation.current)return;
    const c=new AbortController();operation.current=c;
    setBusy(true);setError("");setNotice("");show(null);
    try{
      const data=await gateway.load(c.signal);
      if(current(c))show(data===null?null:projectManagedSnapshot(data,itemId,householdId));
    }catch{if(current(c))setError("Impossible de vérifier la fiche ou vos droits. Actualisez avant de modifier.");}
    finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  useEffect(()=>{
    mounted.current=true;void load();
    return ()=>{mounted.current=false;operation.current?.abort();operation.current=null;};
  },[gateway]);
  async function mutate(kind:"terms"|"possession"|"trash",changes?:CommercialChanges){
    if(operation.current||!snapshot?.canManage)return;
    const previous=snapshot,selection={possession,date:date||null};
    if(kind==="possession"&&(!validPossessionChange(selection)||confirm!=="possession")){
      setError("Vérifiez la situation du bien et la date.");return;
    }
    if(kind==="trash"&&confirm!=="trash")return;
    const c=new AbortController();operation.current=c;
    setBusy(true);setError("");setNotice("");setConfirm(null);
    const target={id:previous.id,revision:previous.revision,confirmed:true as const};
    try{
      if(kind==="trash"){
        const receipt=await gateway.trash(target,c.signal);
        if(!current(c))return;
        if(!confirmedItemTrash(receipt,previous))throw Error("Unconfirmed removal");
        show(null);setNotice("Objet mis à la corbeille. Les justificatifs sont conservés.");setSection("trash");
      }else if(kind==="possession"){
        const data=await gateway.savePossession({...target,...selection},c.signal);
        if(!current(c))return;
        const next=verifyNextManagedSnapshot(data,previous);
        if(next.possession!==selection.possession||next.possessionDate!==selection.date)throw Error("Unconfirmed possession");
        show(next);setNotice("Situation du bien enregistrée.");
      }else{
        const result=await saveManagedCommercial(gateway,previous,changes??{},c.signal);
        if(!current(c))return;
        if(result.status!=="saved")throw Error("Unconfirmed terms");
        show(result.snapshot);setNotice("Garanties enregistrées.");
      }
    }catch{
      // Do not rebase or retry an uncertain save automatically. A committed
      // write may have lost its response. Clear stale values before refresh.
      if(current(c)){show(null);setError("Modification non confirmée. Actualisez la fiche avant toute nouvelle tentative ; aucun nouvel enregistrement automatique.");}
    }finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  return <section aria-label="Gestion sécurisée de la fiche" className="space-y-4 rounded-lg border p-4">
    <h2 className="text-lg font-semibold">Gestion de la fiche</h2>
    <p className="text-sm text-muted-foreground">{householdId===null?"Espace personnel":"Espace du foyer"}</p>
    <nav aria-label="Gestion et corbeille" className="flex flex-wrap gap-2">
      <Button type="button" disabled={busy} variant={section==="edit"?"default":"outline"} onClick={()=>{setSection("edit");setConfirm(null);void load();}}>Fiche</Button>
      {snapshot&&<Button type="button" disabled={busy} variant={section==="history"?"default":"outline"} onClick={()=>{setSection("history");setConfirm(null);}}>Historique</Button>}
      <Button type="button" disabled={busy} variant={section==="trash"?"default":"outline"} onClick={()=>{setSection("trash");setConfirm(null);show(null);}}>Corbeille</Button>
    </nav>
    {busy&&<p role="status">Vérification en cours…</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
    {section==="trash"&&<DocumentTrashPanel sessionKey={scopeKey} gateway={gateway.trashGateway}/>}
    {section==="history"&&snapshot&&<ItemHistoryPanel itemId={itemId} scopeKey={JSON.stringify([scopeKey,snapshot.revision])} gateway={gateway.history} actorNames={actorNames}/>}
    {section==="edit"&&<>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void load()}>Actualiser la fiche</Button>
      {!snapshot&&!busy&&!error&&<p>Fiche active protégée indisponible. Vérifiez la corbeille ou vos droits.</p>}
      {snapshot&&<>
        <h3 className="break-words font-medium">{snapshot.name}</h3>
        <p className="text-sm">Situation du bien : {POSSESSION_LABELS[snapshot.possession]}{snapshot.possessionDate?" · "+snapshot.possessionDate.split("-").reverse().join("/"):""}</p>
        {!snapshot.canManage?<p className="text-sm text-muted-foreground">Consultation uniquement : vous ne pouvez pas modifier cette fiche.</p>:<fieldset disabled={busy} className="min-w-0 space-y-4">
          <CommercialWarrantyForm key={snapshot.revision} item={snapshot} onConfirm={(_patch,changes)=>void mutate("terms",changes)}/>
          <div className="space-y-2 border-t pt-3">
            <label htmlFor="managed-possession" className="text-sm font-medium">Situation du bien</label>
            <select id="managed-possession" className="h-11 w-full rounded-md border bg-background px-2" value={possession} onChange={e=>{
              const next=e.target.value as Possession;setPossession(next);if(next==="unspecified")setDate("");setConfirm(null);
            }}>{Object.entries(POSSESSION_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
            <label htmlFor="managed-possession-date" className="text-sm">Date constatée (facultative)</label>
            <Input id="managed-possession-date" type="date" disabled={possession==="unspecified"} value={date} onChange={e=>{setDate(e.target.value);setConfirm(null);}}/>
            <p className="text-xs text-muted-foreground">Cette déclaration ne change ni les droits de partage, ni le montant d’achat, ni les garanties ou rappels.</p>
            <Button type="button" variant="outline" disabled={possession===snapshot.possession&&(date||null)===snapshot.possessionDate} onClick={()=>setConfirm("possession")}>Vérifier la situation</Button>
            {confirm==="possession"&&<div role="group" aria-label="Confirmation de la situation" className="space-y-2 rounded border p-2">
              <p>Enregistrer la situation « {POSSESSION_LABELS[possession]} » sans modifier les autres informations ?</p>
              <Button type="button" variant="outline" onClick={()=>setConfirm(null)}>Annuler</Button>
              <Button type="button" onClick={()=>void mutate("possession")}>Confirmer la situation</Button>
            </div>}
          </div>
          <div className="space-y-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={()=>setConfirm("trash")}>Mettre l’objet à la corbeille</Button>
            {confirm==="trash"&&<div role="group" aria-label="Confirmation de mise à la corbeille" className="space-y-2 rounded border p-2">
              <p>Mettre cette fiche de côté ? Ses factures restent conservées. Vous pourrez restaurer la fiche.</p>
              <Button type="button" variant="outline" onClick={()=>setConfirm(null)}>Annuler</Button>
              <Button type="button" onClick={()=>void mutate("trash")}>Confirmer la mise à la corbeille</Button>
            </div>}
          </div>
        </fieldset>}
      </>}
    </>}
  </section>;
}
