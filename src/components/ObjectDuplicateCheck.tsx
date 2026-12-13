import { useEffect,useRef,useState } from "react";
import { Button } from "@/components/ui/button";
import type { DuplicateCheckResult } from "@/lib/duplicate-access";
import type { DuplicateObject } from "@/lib/duplicate-detection";

type Gateway=(draft:DuplicateObject,signal:AbortSignal)=>Promise<DuplicateCheckResult>;
/** A read-only check, not a save gate. It cannot merge or delete records. */
export function ObjectDuplicateCheck({draft,scopeKey,load,disabled=false}:{draft:DuplicateObject;scopeKey:string;load:Gateway;disabled?:boolean}){
  // Changing any comparison field invalidates the displayed result immediately.
  const key=JSON.stringify([scopeKey,draft.scope,draft.id,draft.name,draft.brand,draft.store,draft.price,draft.purchaseDate,draft.orderNumber,draft.description]);
  return <CheckSession key={key} draft={draft} load={load} disabled={disabled}/>;
}
function CheckSession({draft,load,disabled}:{draft:DuplicateObject;load:Gateway;disabled:boolean}){
  const [result,setResult]=useState<DuplicateCheckResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  const check=async()=>{
    if(active.current||disabled||!draft.name.trim())return;
    const c=new AbortController();active.current=c;
    setBusy(true);setResult(null);setError("");
    try{
      const data=await load(draft,c.signal);
      if(!c.signal.aborted)setResult(data);
    }catch{if(!c.signal.aborted)setError("Vérification indisponible. Aucun résultat fiable ; vous pouvez réessayer.");}
    finally{if(active.current===c){active.current=null;setBusy(false);}}
  };
  return <section aria-label="Vérification des doublons" className="space-y-2 rounded-md border p-3">
    <p className="text-sm font-medium">Vérifier les doublons</p>
    <p className="text-xs text-muted-foreground">Une même facture peut concerner plusieurs objets. Ce contrôle facultatif ne modifie aucune fiche.</p>
    <Button type="button" variant="outline" className="w-full" disabled={disabled||busy||!draft.name.trim()} onClick={()=>void check()}>{busy?"Vérification…":"Rechercher des objets similaires"}</Button>
    {error&&<p role="alert" className="text-sm">{error}</p>}
    {result&&<div className="space-y-2" role="status">
      <p className="text-xs text-muted-foreground">{result.examined} fiche(s) examinée(s){!result.complete?" · Recherche partielle":""}.</p>
      {result.matches.length===0?<p className="text-sm">Aucune ressemblance détectée parmi les fiches examinées.</p>:<>
        <p className="text-sm font-medium">Objets à vérifier ({result.matches.length})</p>
        <ul className="space-y-2">{result.matches.slice(0,5).map(match=><li key={match.id} className="rounded border p-2"><p className="break-words text-sm font-medium">{match.name}</p><p className="text-xs">{match.strength==="strong"?"Ressemblance forte":"Doublon possible"} · {match.reasons.join(" · ")}</p></li>)}</ul>
        {result.matches.length>5&&<p className="text-xs">5 résultats affichés sur {result.matches.length}.</p>}
        <p className="text-xs text-muted-foreground">Vérifiez les objets existants. Si ce sont des achats distincts, vous pouvez enregistrer normalement.</p>
      </>}
    </div>}
  </section>;
}
