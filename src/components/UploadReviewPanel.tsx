import {useEffect,useRef,useState} from "react";
import {FileCheck2,FileText} from "lucide-react";
import {Button} from "@/components/ui/button";
import {confirmedUploadReview,projectUploadReviews,type UploadReviewEntry,type UploadReviewGateway,type UploadReviewPage} from "@/lib/upload-review";
type Props={scopeKey:string;householdId:string|null;gateway:UploadReviewGateway};
/** Candidate, not mounted in a real route. Key the scope on each authenticated
 * account/session/authorization change. Gateway identity must be stable. */
export function UploadReviewPanel(props:Props){
  return <ReviewSession key={JSON.stringify([props.scopeKey,props.householdId])} {...props}/>;
}
function ReviewSession({householdId,gateway}:Props){
  const [page,setPage]=useState<UploadReviewPage|null>(null);
  const [selected,setSelected]=useState<UploadReviewEntry|null>(null);
  const [busy,setBusy]=useState(true);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const operation=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  const current=(c:AbortController)=>mounted.current&&!c.signal.aborted&&operation.current===c;
  async function load(){
    if(operation.current)return;
    const c=new AbortController();operation.current=c;
    setBusy(true);setPage(null);setSelected(null);setNotice("");setError("");
    try{
      const data=await gateway.list(c.signal);
      if(current(c))setPage(projectUploadReviews(data,householdId));
    }catch{if(current(c))setError("Impossible de vérifier les imports en attente. Actualisez après avoir vérifié votre connexion et vos droits.");}
    finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  useEffect(()=>{
    mounted.current=true;void load();
    return ()=>{mounted.current=false;operation.current?.abort();operation.current=null;};
  },[gateway]);

  async function preserve(){
    if(!selected||operation.current)return;
    const entry=selected,c=new AbortController();operation.current=c;
    // Do not display stale rows during a decision. A failure is never proof
    // of an empty list or a completed publication.
    setSelected(null);setPage(null);setBusy(true);setError("");setNotice("");
    try{
      const result=await gateway.preserve({id:entry.id,reviewAt:entry.reviewAt,confirmed:true},c.signal);
      if(!current(c))return;
      if(!confirmedUploadReview(result,entry)){
        setError("La conservation n’a pas été confirmée. Gardez votre fichier d’origine et actualisez la liste avant de réessayer.");
        return;
      }
      setNotice("Conservation indépendante confirmée. Vérifiez l’état actuel dans votre bibliothèque.");
      try{
        const fresh=await gateway.list(c.signal);
        if(current(c))setPage(projectUploadReviews(fresh,householdId));
      }catch{if(current(c))setError("Conservation confirmée, mais la liste n’a pas pu être actualisée.");}
    }catch{
      if(current(c))setError("Résultat non confirmé. Actualisez les imports en attente avant toute nouvelle demande ; ne créez pas de doublon.");
    }finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  return <section aria-label="Imports en attente" className="space-y-3 rounded-lg border p-4">
    <h2 className="flex items-center gap-2 font-semibold"><FileCheck2 className="h-5 w-5" aria-hidden="true"/>Imports en attente</h2>
    <p className="text-sm font-medium">{householdId===null?"Espace personnel":"Espace du foyer"}</p>
    <p className="text-sm text-muted-foreground">Retrouvez les imports déjà reçus et vérifiés qui attendent votre décision parce que la fiche a changé. Vous pouvez les conserver dans leur espace d’origine, sans association. Les transferts non terminés et les anciens justificatifs à identifier ne figurent pas dans cette liste.</p>
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void load()}>Actualiser les imports</Button>
    {busy&&<p role="status" className="text-sm">Vérification en cours…</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {error&&<p role="alert" className="text-sm">{error}</p>}
    {page&&!page.complete&&<p role="alert" className="text-sm">Liste partielle : actualisez après avoir traité les demandes affichées.</p>}
    {page&&!page.entries.length&&<p className="text-sm">{page.complete?"Aucun import en attente de revue dans cet espace.":"Aucun import trouvé dans les résultats chargés."}</p>}
    {page&&<ul className="divide-y rounded-lg border empty:hidden">
      {page.entries.map(entry=><li key={entry.id} className="flex flex-wrap items-center gap-3 p-3">
        <FileText className="h-5 w-5 shrink-0" aria-hidden="true"/>
        <div className="min-w-0 flex-1"><p className="break-all font-medium">{entry.name}</p>
          <p className="text-xs text-muted-foreground">{(entry.byteSize/1024/1024).toFixed(2)} Mio · {new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Paris"}).format(new Date(entry.reviewAt))}</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={"Conserver "+entry.name} onClick={()=>setSelected(entry)}>Conserver</Button>
      </li>)}
    </ul>}
    {selected&&<div role="group" aria-label="Confirmation de conservation" className="space-y-3 rounded-lg border p-3">
      <p className="font-medium">Conserver « {selected.name} » sans association ?</p>
      <p className="text-sm text-muted-foreground">Le justificatif sera conservé dans son {householdId===null?"espace personnel":"foyer"} d’origine, selon les droits actuels. Aucun objet ne sera modifié ni restauré. Aucune nouvelle copie ne sera créée.</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={()=>setSelected(null)}>Annuler</Button><Button type="button" disabled={busy} onClick={()=>void preserve()}>Confirmer la conservation</Button></div>
    </div>}
  </section>;
}
