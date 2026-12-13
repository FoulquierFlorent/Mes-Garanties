import { useEffect, useRef, useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { projectHistoryPage, type HistoryPage } from "@/lib/item-history";
export type ItemHistoryGateway = { list: (itemId:string,signal:AbortSignal)=>Promise<{rows:unknown;complete:boolean}> };
/** Read-only candidate, not mounted in a real route. Scope key must change
 * whenever account, membership, item visibility or authorization changes. */
export function ItemHistoryPanel({itemId,scopeKey,gateway,actorNames}:{itemId:string;scopeKey:string;gateway:ItemHistoryGateway;actorNames:Readonly<Record<string,string>>}){
  return <HistorySession key={JSON.stringify([scopeKey,itemId])} itemId={itemId} gateway={gateway} actorNames={actorNames}/>;
}
function HistorySession({itemId,gateway,actorNames}:{itemId:string;gateway:ItemHistoryGateway;actorNames:Readonly<Record<string,string>>}){
  const [page,setPage]=useState<HistoryPage|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const pending=useRef<AbortController|null>(null);
  const load=async()=>{
    if(pending.current)return;
    const c=new AbortController();pending.current=c;
    setBusy(true);setError("");setPage(null);
    try{
      const data=await gateway.list(itemId,c.signal);
      if(!c.signal.aborted)setPage(projectHistoryPage(data.rows,itemId,data.complete===true));
    }catch{if(!c.signal.aborted)setError("Historique indisponible. Vérifiez la connexion et les autorisations, puis actualisez.");}
    finally{if(pending.current===c){pending.current=null;setBusy(false);}}
  };
  useEffect(()=>{void load();return()=>{pending.current?.abort();pending.current=null;};},[gateway,itemId]);
  return <section aria-label="Historique des modifications" className="space-y-3">
    <h2 className="flex items-center gap-2 font-semibold"><History className="h-5 w-5" aria-hidden="true"/>Historique des modifications</h2>
    <p className="text-sm text-muted-foreground">Modifications enregistrées par le système. Les informations confidentielles ne sont pas recopiées ici.</p>
    <Button type="button" variant="outline" disabled={busy} onClick={()=>void load()}>Actualiser</Button>
    {busy&&<p role="status">Chargement de l’historique…</p>}
    {error&&<p role="alert">{error}</p>}
    {page&&!page.complete&&<p role="alert">Historique partiel : certains événements ne sont pas chargés.</p>}
    {page&&page.events.length===0&&<p>{page.complete?"Aucune modification enregistrée dans cet historique.":"Aucun événement dans les résultats chargés."}</p>}
    {page&&<ol className="space-y-3">{page.events.map(event=><li key={event.revision} className="rounded-lg border p-3">
      <p className="font-medium">{Object.prototype.hasOwnProperty.call(actorNames,event.actorId)&&actorNames[event.actorId]?.trim()||"Membre non identifié"}</p>
      <p className="text-xs text-muted-foreground">{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Paris"}).format(new Date(event.changedAt))}</p>
      <ul className="mt-2 space-y-1">{event.changes.map((c,index)=><li key={index}><p className="text-sm">{c.label}</p>{c.before!==undefined&&c.after!==undefined&&<p className="text-xs text-muted-foreground">Avant : {c.before} · Après : {c.after}</p>}</li>)}</ul>
    </li>)}</ol>}
  </section>;
}
