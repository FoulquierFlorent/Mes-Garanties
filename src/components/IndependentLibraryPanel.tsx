import {useEffect,useRef,useState} from "react";
import {Download,FileText,FolderOpen,Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {saveOrShareBlob} from "@/lib/authenticated-download";
import {confirmedIndependentTrash,projectIndependentPage,type IndependentEntry,type IndependentLibraryGateway} from "@/lib/independent-library";
type Props={scopeKey:string;householdId:string|null;gateway:IndependentLibraryGateway};
/** Candidate library reads originals directly; not dependent on an item folder. */
export function IndependentLibraryPanel(props:Props){
  return <LibrarySession key={JSON.stringify([props.scopeKey,props.householdId])} {...props}/>;
}
function LibrarySession({householdId,gateway}:Props){
  const [entries,setEntries]=useState<IndependentEntry[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(true);
  const [query,setQuery]=useState("");
  const [kind,setKind]=useState<"all"|"pdf"|"image">("all");
  const [selected,setSelected]=useState<IndependentEntry|null>(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const operation=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  const current=(c:AbortController)=>mounted.current&&!c.signal.aborted&&operation.current===c;
  function clear(){setEntries([]);setCursor(null);setLoaded(false);setSelected(null);}
  async function load(append=false){
    if(operation.current||append&&!cursor)return;
    const c=new AbortController();operation.current=c;
    const from=append?cursor:null;
    setBusy(true);setError("");setNotice("");setSelected(null);
    if(!append)clear();
    try{
      const data=await gateway.list(from,c.signal);
      if(!current(c))return;
      const page=projectIndependentPage(data,householdId,from);
      setEntries(old=>append?[...old,...page.entries]:page.entries);
      setCursor(page.nextCursor);setLoaded(true);
    }catch{if(current(c)){clear();setError("Impossible de vérifier la bibliothèque. Vérifiez votre connexion et vos droits, puis actualisez.");}}
    finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  useEffect(()=>{
    mounted.current=true;void load();
    return ()=>{mounted.current=false;operation.current?.abort();operation.current=null;};
  },[gateway]);

  async function download(entry:IndependentEntry){
    if(operation.current)return;
    const c=new AbortController();operation.current=c;
    setBusy(true);setNotice("");setError("");setSelected(null);
    try{
      const blob=await gateway.download({id:entry.id,revision:entry.revision},c.signal);
      if(!current(c))return;
      if(blob.size!==entry.byteSize||blob.type!==entry.mediaType)throw Error("Unverified original");
      await saveOrShareBlob(blob,entry.name,{title:"Enregistrer mon justificatif"});
      if(current(c))setNotice("Vérifiez que l’original a bien été enregistré à l’emplacement choisi.");
    }catch{if(current(c)){clear();setError("Téléchargement non confirmé. Actualisez pour vérifier vos documents et vos droits.");}}
    finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }

  async function trash(){
    if(!selected||!selected.canTrash||operation.current)return;
    const entry=selected,c=new AbortController();operation.current=c;
    setBusy(true);setNotice("");setError("");clear();
    try{
      const result=await gateway.trash({id:entry.id,revision:entry.revision,confirmed:true},c.signal);
      if(!current(c))return;
      if(!confirmedIndependentTrash(result,entry)){
        setError("La mise à la corbeille n’a pas été confirmée. Actualisez avant de réessayer.");return;
      }
      setNotice("Justificatif mis à la corbeille. Les octets de l’original sont conservés.");
      try{
        const data=await gateway.list(null,c.signal);
        if(current(c)){const page=projectIndependentPage(data,householdId,null);setEntries(page.entries);setCursor(page.nextCursor);setLoaded(true);}
      }catch{if(current(c))setError("Mise à la corbeille confirmée, mais la bibliothèque n’a pas pu être actualisée.");}
    }catch{if(current(c))setError("Résultat non confirmé. Actualisez la bibliothèque et la corbeille avant toute nouvelle demande.");}
    finally{if(operation.current===c){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  const normalize=(text:string)=>text.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
  const visible=entries.filter(entry=>normalize(entry.name).includes(normalize(query.trim()))&&
    (kind==="all"||(kind==="pdf"?entry.mediaType==="application/pdf":entry.mediaType.startsWith("image/"))));
  return <section aria-label="Bibliothèque indépendante" className="space-y-3 rounded-lg border p-4">
    <h2 className="flex items-center gap-2 font-semibold"><FolderOpen className="h-5 w-5" aria-hidden="true"/>Bibliothèque indépendante</h2>
    <p className="text-sm text-muted-foreground">Vos originaux accessibles, même sans fiche associée. Le nombre d’associations indique uniquement les objets actifs visibles. L’aperçu HEIC peut être indisponible ; le téléchargement conserve l’original.</p>
    <Input type="search" aria-label="Rechercher dans les originaux" placeholder="Nom du justificatif…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="flex flex-wrap gap-2">
      {(["all","pdf","image"] as const).map(value=><Button key={value} type="button" size="sm" variant={kind===value?"default":"outline"} aria-pressed={kind===value} onClick={()=>setKind(value)}>{value==="all"?"Tous":value==="pdf"?"PDF":"Images"}</Button>)}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void load()}>Actualiser la bibliothèque</Button>
    </div>
    {busy&&<p role="status">Vérification en cours…</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
    {cursor&&<p className="text-xs text-muted-foreground">Résultats partiels : la recherche porte sur les originaux déjà chargés.</p>}
    {loaded&&!visible.length&&!busy&&<p className="text-sm">{entries.length?"Aucun résultat dans les originaux chargés.":cursor?"Aucun original dans cette page.":"Aucun original accessible dans cet espace au moment de la lecture."}</p>}
    <ul className="divide-y rounded-lg border empty:hidden">
      {visible.map(entry=><li key={entry.id} className="flex flex-wrap items-center gap-2 p-3">
        <FileText className="h-5 w-5 shrink-0" aria-hidden="true"/>
        <div className="min-w-0 flex-1"><p className="break-all font-medium">{entry.name}</p><p className="text-xs text-muted-foreground">{(entry.byteSize/1024/1024).toFixed(2)} Mio · {entry.visibleLinks} association(s) visible(s)</p></div>
        <Button type="button" size="icon" variant="outline" disabled={busy} aria-label={"Télécharger "+entry.name} onClick={()=>void download(entry)}><Download className="h-4 w-4" aria-hidden="true"/></Button>
        {entry.canTrash&&<Button type="button" size="icon" variant="outline" disabled={busy} aria-label={"Mettre à la corbeille "+entry.name} onClick={()=>setSelected(entry)}><Trash2 className="h-4 w-4" aria-hidden="true"/></Button>}
      </li>)}
    </ul>
    {cursor&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void load(true)}>Charger les originaux suivants</Button>}
    {selected&&<div role="group" aria-label="Confirmation de mise à la corbeille" className="space-y-2 rounded-lg border p-3">
      <p className="font-medium">Mettre « {selected.name} » à la corbeille ?</p>
      <p className="text-sm">L’original est conservé. Il sera masqué de la bibliothèque et de ses associations actives jusqu’à restauration. Aucun objet ne sera supprimé.</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={()=>setSelected(null)}>Annuler</Button><Button type="button" onClick={()=>void trash()}>Confirmer la mise à la corbeille</Button></div>
    </div>}
  </section>;
}
