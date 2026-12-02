import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { lookupProductPhoto } from "@/lib/product-photo.functions";
import { validProductBarcode, type ProductPhotoMatch } from "@/lib/product-photo";
import { BookCoverSuggestion } from "@/components/BookCoverSuggestion";
import { isbnCoverUrl } from "@/lib/product-photo";

function BarcodeSuggestion({ barcode, disabled, onSelect }: {
  barcode: string; disabled: boolean; onSelect: (file: File) => void;
}) {
  const lookup = useServerFn(lookupProductPhoto);
  const [match, setMatch] = useState<ProductPhotoMatch | null>(null);
  const [status, setStatus] = useState<"searching" | "ready" | "missing" | "error">("searching");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;
  useEffect(() => {
    let active = true;
    setStatus("searching");
    setMatch(null);
    const timer = setTimeout(() => {
      void lookupRef.current({data:{barcode}}).then(result => {
        if (!active) return;
        setMatch(result);
        setStatus(result ? "ready" : "missing");
      }).catch(() => { if (active) setStatus("error"); });
    }, 350);
    return () => { active = false; clearTimeout(timer); request.current?.abort(); };
  }, [barcode]);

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
        onSelect(new File([blob], "produit-" + barcode + "." + ext,{type:blob.type}));
      }
    } catch { setMessage("Image indisponible : ajoutez une photo manuellement."); }
    finally { clearTimeout(timeout); setBusy(false); }
  }
  if (status === "searching") return <p role="status" className="text-xs text-muted-foreground">Recherche d’une photo par code-barres…</p>;
  if (!match || status !== "ready") return <p className="text-xs text-muted-foreground">Aucune photo de catalogue vérifiée. Vous pouvez ajouter votre propre photo.</p>;
  return <section className="space-y-2 rounded-md border p-3">
    <img src={match.imageUrl} alt={match.name} referrerPolicy="no-referrer" className="max-h-40 w-auto rounded" onError={() => setStatus("missing")} />
    <p className="text-sm">{match.name}{match.brand ? " — " + match.brand : ""}</p>
    <p className="text-xs text-muted-foreground">Source : <a className="underline" href={match.sourceUrl} target="_blank" rel="noopener noreferrer">Open Products Facts</a>. Vérifiez qu’il s’agit du bon produit avant d’ajouter la photo.</p>
    <Button type="button" variant="outline" disabled={busy || disabled} onClick={() => void attach()}>{busy ? "Ajout…" : "Utiliser cette photo"}</Button>
    {message && <p role="status" className="text-xs">{message}</p>}
  </section>;
}
export function ProductPhotoSuggestion({reference,disabled,onSelect}: {reference:string;disabled:boolean;onSelect:(file:File)=>void}) {
  if (isbnCoverUrl(reference)) return <BookCoverSuggestion key={reference} reference={reference} disabled={disabled} onSelect={onSelect} />;
  const barcode = validProductBarcode(reference);
  return barcode ? <BarcodeSuggestion key={barcode} barcode={barcode} disabled={disabled} onSelect={onSelect}/> : null;
}
