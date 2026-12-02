import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isbnCoverUrl } from "@/lib/product-photo";

export function BookCoverSuggestion({ reference, disabled, onSelect }: {
  reference: string; disabled: boolean; onSelect: (file: File) => void;
}) {
  const url = isbnCoverUrl(reference);
  const [available, setAvailable] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  if (!url || missing) return null;
  async function attach() {
    if (!url || busy || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("cover");
      const blob = await response.blob();
      if (!/^image\/(?:jpeg|png|webp)$/.test(blob.type) || blob.size < 100 || blob.size > 5_000_000) throw new Error("cover");
      if (!controller.signal.aborted) {
        onSelect(new File([blob], "couverture-isbn." + (blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg"), { type: blob.type }));
        setMessage("Couverture ajoutée aux photos.");
      }
    } catch {
      if (!controller.signal.aborted) setMessage("Impossible de joindre la couverture. Vous pouvez ajouter une photo manuellement.");
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) setBusy(false);
    }
  }
  return <section className="space-y-2 rounded-md border p-3">
    <img src={url} alt="Couverture proposée pour cet ISBN" referrerPolicy="no-referrer" className="max-h-40 w-auto rounded"
      onLoad={e => { if (e.currentTarget.naturalWidth > 1) setAvailable(true); else setMissing(true); }}
      onError={() => setMissing(true)} />
    {available && <><p className="text-xs text-muted-foreground">Couverture proposée par Open Library. Vérifiez l’édition avant de l’ajouter.</p>
    <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void attach()}>{busy ? "Ajout…" : "Utiliser cette couverture"}</Button></>}
    {message && <p role="status" className="text-xs">{message}</p>}
  </section>;
}
