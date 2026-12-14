import { useEffect,useRef,useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ORIGINAL_MAX_BYTES } from "@/lib/original-media";

export type ImportTarget={id:string;name:string;revision:number};
export type OriginalImportRequest={
  id:string;token:string;householdId:string|null;itemId:string|null;
  revision:number|null;allowIndependent:boolean;file:File;confirmed:true;
};
export type OriginalImportResult=
  |{status:"published";documentId:string;outcome:"linked"|"independent";linkedRevision:number|null}
  |{status:"needs_review";documentId:string}
  |{status:"interrupted"|"denied"|"quarantined"};
export type OriginalImportGateway={
  submit:(request:OriginalImportRequest,signal:AbortSignal)=>Promise<OriginalImportResult>;
};
type Props={
  scopeKey:string;householdId:string|null;target:ImportTarget|null;
  gateway:OriginalImportGateway;
  onPublished?:()=>void;
};
type Outcome=OriginalImportResult|{status:"uncertain"};

/** Candidate panel only. The caller must supply a new scope key on any
 * authorization change. All authorization and file verification belong
 * to the trusted gateway; client checks are only for usability. */
export function OriginalImportPanel(props:Props){
  const key=JSON.stringify([props.scopeKey,props.householdId,props.target?.id??null,props.target?.revision??null]);
  return <ImportSession key={key} {...props}/>;
}
function ImportSession({householdId,target,gateway,onPublished}:Props){
  const [file,setFile]=useState<File|null>(null);
  const [fileInputKey,setFileInputKey]=useState(0);
  const [allowIndependent,setAllowIndependent]=useState(target===null);
  const [busy,setBusy]=useState(false);
  const [outcome,setOutcome]=useState<Outcome|null>(null);
  const [error,setError]=useState("");
  const request=useRef<OriginalImportRequest|null>(null);
  const pending=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;pending.current?.abort();pending.current=null;request.current=null;};
  },[gateway]);

  function selectFile(next:File|null){
    if(request.current||pending.current)return;
    setError("");setFile(null);
    if(!next)return;
    if(next.size<1||next.size>ORIGINAL_MAX_BYTES||!/\.(?:pdf|jpe?g|png|webp|heic|heif)$/i.test(next.name)){
      setError("Choisissez un PDF ou une image JPEG, PNG, WebP, HEIC ou HEIF compatible de 8 Mio maximum.");return;
    }
    setFile(next);
  }
  async function submit(){
    if(pending.current||!file)return;
    // Keep the reservation immutable in memory until a confirmed outcome.
    // Retrying never creates a new ID, changes the selected file or target,
    // or broadens an independent-publication authorization.
    if(request.current&&outcome?.status!=="interrupted"&&outcome?.status!=="uncertain")return;
    try{
      request.current??={
        id:crypto.randomUUID(),token:crypto.randomUUID(),householdId,
        itemId:target?.id??null,revision:target?.revision??null,
        allowIndependent,confirmed:true,file
      };
    }catch{setError("Impossible de préparer une réservation sûre sur cet appareil.");return;}
    const current=request.current;
    const c=new AbortController();pending.current=c;
    setBusy(true);setError("");setOutcome(null);
    try{
      const result=await gateway.submit(current,c.signal);
      if(!mounted.current||c.signal.aborted)return;
      if(result.status==="published"){
        const valid=result.documentId===current.id&&
          ((result.outcome==="linked"&&current.itemId!==null&&current.revision!==null&&result.linkedRevision===current.revision+1)||
          (result.outcome==="independent"&&current.allowIndependent&&result.linkedRevision===null));
        if(!valid)throw Error("Unexpected publication");
      }else if(result.status==="needs_review"){
        if(result.documentId!==current.id)throw Error("Unexpected pending receipt");
      }else if(!["interrupted","denied","quarantined"].includes(result.status)){
        throw Error("Unexpected upload response");
      }
      setOutcome(result);
      if(result.status==="published")onPublished?.();
    }catch{
      if(mounted.current&&!c.signal.aborted)setOutcome({status:"uncertain"});
    }finally{
      if(pending.current===c){pending.current=null;if(mounted.current)setBusy(false);}
    }
  }
  const retry=outcome?.status==="interrupted"||outcome?.status==="uncertain";
  const locked=request.current!==null||busy;
  return <section aria-label="Importer un justificatif" className="space-y-3 rounded-lg border p-4">
    <h2 className="flex items-center gap-2 font-semibold"><Upload className="h-5 w-5" aria-hidden="true"/>Importer un justificatif</h2>
    <p className="text-sm">{householdId===null?"Espace personnel":"Espace du foyer"} · {target?"Objet : "+target.name:"Bibliothèque indépendante, sans objet associé"}</p>
    <p className="text-xs text-muted-foreground">PDF, JPEG, PNG, WebP, HEIC ou HEIF compatible, 8 Mio maximum. L’original est conservé sans recompression. L’aperçu ou la lecture OCR HEIC peut être indisponible. Aucun scan IA distant n’est lancé ici.</p>
    <label className="block text-sm">Sélectionner un original
      <input key={fileInputKey} type="file" className="mt-1 block w-full" aria-label="Sélectionner un original" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={locked} onChange={e=>selectFile(e.target.files?.[0]??null)}/>
    </label>
    {file&&<p className="break-all text-sm font-medium">{file.name}</p>}
    {target&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={allowIndependent} disabled={locked} onChange={e=>setAllowIndependent(e.target.checked)}/>Conserver le justificatif sans association si la fiche a changé pendant l’import.</label>}
    {error&&<p role="alert" className="text-sm">{error}</p>}
    {busy&&<p role="status" className="text-sm">Vérification et import en cours…</p>}
    {outcome?.status==="published"&&<p role="status" className="text-sm">{outcome.outcome==="linked"?"Publication et association confirmées.":"Publication indépendante confirmée, sans association à une fiche."} Actualisez la bibliothèque pour vérifier l’état actuel.</p>}
    {outcome?.status==="needs_review"&&<p role="alert" className="text-sm">Le justificatif reste en attente de revue. La fiche a changé et aucune association n’a été confirmée. Gardez votre copie d’origine ; ne recommencez pas avec une nouvelle réservation.</p>}
    {outcome?.status==="quarantined"&&<p role="alert" className="text-sm">La vérification n’a pas abouti. Aucun remplacement n’est autorisé. Conservez votre original et faites vérifier cette demande.</p>}
    {outcome?.status==="denied"&&<p role="alert" className="text-sm">L’import n’est pas autorisé ou confirmé. Conservez votre original et vérifiez les droits avant toute nouvelle demande.</p>}
    {retry&&<p role="alert" className="text-sm">Résultat non confirmé. Vous pouvez vérifier et reprendre cette même réservation sans créer de nouvel import.</p>}
    {(!locked||retry||busy)&&<Button type="button" disabled={!file||busy} onClick={()=>void submit()}>{busy?"Import en cours…":retry?"Vérifier et reprendre le même import":"Confirmer l’import"}</Button>}
    {outcome?.status==="published"&&<Button type="button" variant="outline" onClick={()=>{
      if(pending.current)return;
      request.current=null;setFile(null);setOutcome(null);setError("");setAllowIndependent(target===null);setFileInputKey(n=>n+1);
    }}>Importer un autre justificatif</Button>}
    <p className="text-xs text-muted-foreground">Conservez votre fichier d’origine. La reprise de cette réservation dans ce formulaire n’est disponible que tant qu’il reste ouvert ; aucune persistance locale n’est activée.</p>
  </section>;
}
