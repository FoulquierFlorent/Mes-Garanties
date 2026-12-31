import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { lookupProductPhoto, lookupModelPhoto, getWebPhotoAvailability, lookupWebProductPhoto, downloadVerifiedProductPhoto } from "@/lib/product-photo.functions";
import { verifiedModelPhoto, validProductBarcode, productModelQuery, type ProductPhotoMatch } from "@/lib/product-photo";
import { BookCoverSuggestion } from "@/components/BookCoverSuggestion";
import { isbnCoverUrl } from "@/lib/product-photo";
import { Input } from "@/components/ui/input";
import { trustedPhotoDownloadUrl, type WebPhotoCandidate } from "@/lib/web-product-photo";

function photoFile(blob: Blob, name: string) {
  if (!/^image\/(?:jpeg|png|webp)$/.test(blob.type) || blob.size < 100 || blob.size > 5_000_000) return;
  const extension = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], name + "." + extension, {type:blob.type});
}

async function importProductPhoto(urls: string[], filename:string, relay: (options:{data:{url:string}})=>Promise<{type:string;base64:string}|null>, signal:AbortSignal):Promise<File|undefined> {
  for (const url of new Set(urls)) {
    if (signal.aborted) return;
    try {
      const response = await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal,redirect:"error"});
      const file = response.ok ? photoFile(await response.blob(), filename) : undefined;
      if (file) return file;
    } catch { /* Continue with a permitted relay or the next candidate URL. */ }
    if (signal.aborted || !trustedPhotoDownloadUrl(url)) continue;
    try {
      const downloaded = await relay({data:{url}});
      if (downloaded && !signal.aborted) {
        const bytes = Uint8Array.from(atob(downloaded.base64), char => char.charCodeAt(0));
        const file = photoFile(new Blob([bytes],{type:downloaded.type}), filename);
        if (file) return file;
      }
    } catch { /* The source can still be opened manually. */ }
  }
  return undefined;
}

function CandidatePreview({candidate}:{candidate:WebPhotoCandidate}) {
  const [unusable,setUnusable] = useState<string[]>([]);
  const url = [candidate.thumbnailUrl,candidate.imageUrl].find(value=>!unusable.includes(value));
  return url ? <img src={url} alt={candidate.caption} referrerPolicy="no-referrer"
    className="mx-auto max-h-40 max-w-full object-contain rounded"
    onError={()=>setUnusable(previous=>[...previous,url])}/> :
    <p className="text-xs text-muted-foreground">Aperçu indisponible. Vous pouvez encore essayer d’importer cette photo ou consulter la source.</p>;
}

function WebPhotoSuggestion({brand,model,disabled,onSelect}:{brand:string;model:string;disabled:boolean;onSelect:(file:File,source?:string)=>void}) {
  const lookup=useServerFn(lookupWebProductPhoto);
  const lookupRef=useRef(lookup);
  lookupRef.current=lookup;
  const [results,setResults]=useState<WebPhotoCandidate[]|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const relay=useServerFn(downloadVerifiedProductPhoto);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{
    let active=true;
    void lookupRef.current({data:{brand,model}}).then(value=>{
      if(!active)return;
      setResults(value.candidates);
      if(value.limited)setMessage("Limite temporaire de recherche atteinte.");
    }).catch(()=>{if(active)setResults([]);});
    return()=>{active=false;request.current?.abort();};
  },[brand,model]);
  async function attach(candidate:WebPhotoCandidate){
    if(disabled||busy)return;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setMessage("");
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{
      const file = await importProductPhoto([candidate.imageUrl,candidate.thumbnailUrl],"photo-produit",relay,controller.signal);
      if (!file) throw new Error("image");
      if (!controller.signal.aborted) onSelect(file,candidate.sourceUrl);
    }catch{if(!controller.signal.aborted)setMessage("Cette image ne peut pas être importée. Consultez la source ou ajoutez votre photo.");}
    finally{clearTimeout(timeout);setBusy(false);}
  }
  if(results===null)return <p role="status" className="text-sm text-muted-foreground">Recherche d’une photo du produit sur Internet…</p>;
  return <section className="min-w-0 space-y-3">
    {results.length? <p className="text-sm font-medium">Photos trouvées sur Internet</p>:<p className="text-xs text-muted-foreground">Aucune photo suffisamment précise trouvée. Vous pouvez ajouter votre propre photo.</p>}
    {results.map(candidate=><div key={candidate.imageUrl} className="min-w-0 space-y-2 rounded-md border p-3">
      <CandidatePreview candidate={candidate} />
      <p className="text-xs break-words">{candidate.caption}</p>
      <a href={candidate.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs underline">Voir la source</a>
      <p className="text-xs text-muted-foreground">Vérifiez le modèle et assurez-vous d’avoir les droits d’utilisation avant d’importer cette photo.</p>
      <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" disabled={disabled||busy} onClick={()=>void attach(candidate)}>Utiliser cette photo</Button>
    </div>)}
    {message&&<p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </section>;
}
type Query = { barcode: string } | { brand:string;model:string };
function CatalogSuggestion({ query, disabled, onSelect, webFallback }: {
  query: Query; disabled: boolean; onSelect: (file: File, source?: string) => void; webFallback?:{brand:string;model:string}|undefined;
}) {
  const verified = "brand" in query ? verifiedModelPhoto(query.brand, query.model) : undefined;
  const source = verified ? verified.brand : "Open Products Facts";
  const lookup = useServerFn(lookupProductPhoto);
  const lookupModel = useServerFn(lookupModelPhoto);
  const relay = useServerFn(downloadVerifiedProductPhoto);
  const [match, setMatch] = useState<ProductPhotoMatch | null>(null);
  const [status, setStatus] = useState<"searching" | "ready" | "missing" | "error">("searching");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const lookupRef = useRef({lookup,lookupModel});
  lookupRef.current = {lookup,lookupModel};
  useEffect(() => {
    let active = true;
    setStatus("searching");
    setMatch(null);
    if (verified) {
      setMatch(verified);
      setStatus("ready");
      return () => { request.current?.abort(); };
    }
    const timer = setTimeout(() => {
      const result = "barcode" in query ? lookupRef.current.lookup({data:{barcode:query.barcode}}) : lookupRef.current.lookupModel({data:{brand:query.brand,model:query.model}});
      void result.then(value => {
        if (!active) return;
        setMatch(value);
        setStatus(value ? "ready" : "missing");
      }).catch(() => { if (active) setStatus("error"); });
    }, 350);
    return () => { active = false; clearTimeout(timer); request.current?.abort(); };
  }, [query, verified]);

  async function attach() {
    if (!match || disabled || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const file = await importProductPhoto([match.imageUrl],"photo-catalogue",relay,controller.signal);
      if (!file) throw new Error("image");
      if (!controller.signal.aborted) onSelect(file, source + " — " + match.sourceUrl);
    } catch { setMessage("Image indisponible : ajoutez une photo manuellement."); }
    finally { clearTimeout(timeout); setBusy(false); }
  }
  if (status === "searching") return <p role="status" className="text-xs text-muted-foreground">Recherche d’une photo dans le catalogue…</p>;
  if (!match || status !== "ready") return webFallback ? <WebPhotoSuggestion brand={webFallback.brand} model={webFallback.model} disabled={disabled} onSelect={onSelect}/> : <p className="text-xs text-muted-foreground">Aucune photo de catalogue vérifiée. Vous pouvez ajouter votre propre photo.</p>;
  return <section className="space-y-2 rounded-md border p-3">
    <CandidatePreview key={match.imageUrl} candidate={{imageUrl:match.imageUrl,thumbnailUrl:match.imageUrl,sourceUrl:match.sourceUrl,caption:match.name}} />
    <p className="text-sm">{match.name}{match.brand ? " — " + match.brand : ""}</p>
    <p className="text-xs text-muted-foreground">Source : <a className="underline" href={match.sourceUrl} target="_blank" rel="noopener noreferrer">{source}</a>. Vérifiez qu’il s’agit du bon produit avant d’ajouter la photo.</p>
    <Button type="button" variant="outline" disabled={busy || disabled} onClick={() => void attach()}>{busy ? "Ajout…" : "Utiliser cette photo"}</Button>
    {message && <p role="status" className="text-xs">{message}</p>}
  </section>;
}
export function ProductPhotoSuggestion({reference,brand,model,localOnly,disabled,onSelect,scanDerived=false}: {
  reference:string;brand:string;model:string;localOnly:boolean;disabled:boolean;onSelect:(file:File,source?:string)=>void;scanDerived?:boolean
}) {
  const [code,setCode] = useState(isbnCoverUrl(reference)||validProductBarcode(reference)?reference:"");
  const [searchBrand,setSearchBrand] = useState(brand);
  const [searchModel,setSearchModel] = useState(model);
  const [search,setSearch] = useState<Query | {isbn:string} | null>(() => {
    if (localOnly) return null;
    if (isbnCoverUrl(reference)) return {isbn:reference};
    const barcode = validProductBarcode(reference);
    if (barcode) return {barcode};
    const identity = productModelQuery(brand, model);
    return identity ? {brand:identity.brand, model:identity.model} : null;
  });
  const [webEnabled,setWebEnabled]=useState(false);
  const availability=useServerFn(getWebPhotoAvailability);
  const availabilityRef=useRef(availability);
  availabilityRef.current=availability;
  useEffect(()=>{
    let active=true;
    const identity=productModelQuery(brand,model);
    if(!identity)return;
    void availabilityRef.current().then(value=>{
      if(!active||!value.enabled)return;
      setWebEnabled(true);
      if (scanDerived) setSearch(previous=>previous??(isbnCoverUrl(reference)?{isbn:reference}:validProductBarcode(reference)?{barcode:validProductBarcode(reference)!}:{brand:identity.brand,model:identity.model}));
    }).catch(()=>{});
    return()=>{active=false;};
  },[scanDerived,brand,model,reference]);
  const codeValid = !!isbnCoverUrl(code) || !!validProductBarcode(code);
  const modelValid = !!productModelQuery(searchBrand,searchModel);
  function searchCode() {
    if (isbnCoverUrl(code)) setSearch({isbn:code});
    else {const barcode=validProductBarcode(code); if(barcode) setSearch({barcode});}
  }
  return <section className="space-y-2 rounded-md border p-3">
    <p className="text-sm font-medium">Recherche de photo en ligne</p>
    <p className="text-xs text-muted-foreground">La recherche utilise le code-barres, l’ISBN ou la marque et le modèle. Votre justificatif reste privé.</p>
    {search && ("isbn" in search ? <BookCoverSuggestion key={search.isbn} reference={search.isbn} disabled={disabled} onSelect={file=>onSelect(file,"Open Library — " + (isbnCoverUrl(search.isbn) ?? ""))}/> : <CatalogSuggestion key={JSON.stringify(search)} query={search} disabled={disabled} onSelect={onSelect} webFallback={webEnabled ? ("brand" in search ? search : productModelQuery(brand,model)) : undefined}/>)}
    <Input aria-label="Code-barres ou ISBN du produit" placeholder="Code-barres ou ISBN" value={code} disabled={disabled} onChange={e=>{setCode(e.target.value);setSearch(null);}} />
    <Button type="button" variant="outline" disabled={!codeValid || disabled} onClick={searchCode}>Rechercher par code-barres</Button>
    <div className="grid gap-2 sm:grid-cols-2">
      <Input aria-label="Marque pour la recherche de photo" placeholder="Marque" value={searchBrand} disabled={disabled} onChange={e=>{setSearchBrand(e.target.value);setSearch(null);}} />
      <Input aria-label="Modèle pour la recherche de photo" placeholder="Modèle exact" value={searchModel} disabled={disabled} onChange={e=>{setSearchModel(e.target.value);setSearch(null);}} />
    </div>
    <Button type="button" variant="outline" disabled={!modelValid || disabled} onClick={()=>setSearch({brand:searchBrand.trim(),model:searchModel.trim()})}>Rechercher par marque et modèle</Button>

  </section>;
}
