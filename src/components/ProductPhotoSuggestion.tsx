import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { lookupProductPhoto, lookupModelPhoto } from "@/lib/product-photo.functions";
import { validProductBarcode, productModelQuery, type ProductPhotoMatch } from "@/lib/product-photo";
import { BookCoverSuggestion } from "@/components/BookCoverSuggestion";
import { isbnCoverUrl } from "@/lib/product-photo";
import { Input } from "@/components/ui/input";

type Query = { barcode: string } | { brand:string;model:string };
function CatalogSuggestion({ query, disabled, onSelect }: {
  query: Query; disabled: boolean; onSelect: (file: File, source?: string) => void;
}) {
  const lookup = useServerFn(lookupProductPhoto);
  const lookupModel = useServerFn(lookupModelPhoto);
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
    const timer = setTimeout(() => {
      const result = "barcode" in query ? lookupRef.current.lookup({data:{barcode:query.barcode}}) : lookupRef.current.lookupModel({data:{brand:query.brand,model:query.model}});
      void result.then(value => {
        if (!active) return;
        setMatch(value);
        setStatus(value ? "ready" : "missing");
      }).catch(() => { if (active) setStatus("error"); });
    }, 350);
    return () => { active = false; clearTimeout(timer); request.current?.abort(); };
  }, [query]);

  async function attach() {
    if (!match || disabled || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(match.imageUrl, {credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
      if (!response.ok) throw new Error("image");
      const blob = await response.blob();
      if (!/^image\/(?:jpeg|png|webp)$/.test(blob.type) || blob.size < 100 || blob.size > 5_000_000) throw new Error("image");
      if (!controller.signal.aborted) {
        const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
        onSelect(new File([blob], "photo-catalogue." + ext,{type:blob.type}), "Open Products Facts — " + match.sourceUrl);
      }
    } catch { setMessage("Image indisponible : ajoutez une photo manuellement."); }
    finally { clearTimeout(timeout); setBusy(false); }
  }
  if (status === "searching") return <p role="status" className="text-xs text-muted-foreground">Recherche d’une photo dans le catalogue…</p>;
  if (!match || status !== "ready") return <p className="text-xs text-muted-foreground">Aucune photo de catalogue vérifiée. Vous pouvez ajouter votre propre photo.</p>;
  return <section className="space-y-2 rounded-md border p-3">
    <img src={match.imageUrl} alt={match.name} referrerPolicy="no-referrer" className="max-h-40 w-auto rounded" onError={() => setStatus("missing")} />
    <p className="text-sm">{match.name}{match.brand ? " — " + match.brand : ""}</p>
    <p className="text-xs text-muted-foreground">Source : <a className="underline" href={match.sourceUrl} target="_blank" rel="noopener noreferrer">Open Products Facts</a>. Vérifiez qu’il s’agit du bon produit avant d’ajouter la photo.</p>
    <Button type="button" variant="outline" disabled={busy || disabled} onClick={() => void attach()}>{busy ? "Ajout…" : "Utiliser cette photo"}</Button>
    {message && <p role="status" className="text-xs">{message}</p>}
  </section>;
}
export function ProductPhotoSuggestion({reference,brand,model,localOnly,disabled,onSelect}: {
  reference:string;brand:string;model:string;localOnly:boolean;disabled:boolean;onSelect:(file:File,source?:string)=>void
}) {
  const [code,setCode] = useState(reference);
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
  const codeValid = !!isbnCoverUrl(code) || !!validProductBarcode(code);
  const modelValid = !!productModelQuery(searchBrand,searchModel);
  function searchCode() {
    if (isbnCoverUrl(code)) setSearch({isbn:code});
    else {const barcode=validProductBarcode(code); if(barcode) setSearch({barcode});}
  }
  return <section className="space-y-2 rounded-md border p-3">
    <p className="text-sm font-medium">Recherche de photo en ligne</p>
    <p className="text-xs text-muted-foreground">Seuls le code-barres ou la marque et le modèle confirmés sont envoyés au catalogue, jamais votre justificatif.</p>
    <Input aria-label="Code-barres ou ISBN du produit" placeholder="Code-barres ou ISBN" value={code} disabled={disabled} onChange={e=>{setCode(e.target.value);setSearch(null);}} />
    <Button type="button" variant="outline" disabled={!codeValid || disabled} onClick={searchCode}>Rechercher par code-barres</Button>
    <div className="grid gap-2 sm:grid-cols-2">
      <Input aria-label="Marque pour la recherche de photo" placeholder="Marque" value={searchBrand} disabled={disabled} onChange={e=>{setSearchBrand(e.target.value);setSearch(null);}} />
      <Input aria-label="Modèle pour la recherche de photo" placeholder="Modèle exact" value={searchModel} disabled={disabled} onChange={e=>{setSearchModel(e.target.value);setSearch(null);}} />
    </div>
    <Button type="button" variant="outline" disabled={!modelValid || disabled} onClick={()=>setSearch({brand:searchBrand.trim(),model:searchModel.trim()})}>Rechercher par marque et modèle</Button>
    {search && ("isbn" in search ? <BookCoverSuggestion key={search.isbn} reference={search.isbn} disabled={disabled} onSelect={file=>onSelect(file,"Open Library — " + (isbnCoverUrl(search.isbn) ?? ""))}/> : <CatalogSuggestion key={JSON.stringify(search)} query={search} disabled={disabled} onSelect={onSelect}/>)}
  </section>;
}
