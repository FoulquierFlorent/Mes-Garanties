import { joinReceiptViews } from "@/lib/receipt-views";
import { useReceiptAiConsent } from "@/hooks/useReceiptAiConsent";
import { useEffect, useRef, useState } from "react";
import { getOpenAiReceiptAvailability, analyzeReceiptWithOpenAi } from "@/lib/receipt-openai.functions";
import { toast } from "sonner";
import { Camera, FileText, Image as ImageIcon } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { extractReceiptWithAi } from "@/lib/receipt-ai.functions";
import { parseReceipt, parseReceiptItems, readReceiptText, shortenProductTitle, type ScanFields } from "@/lib/scan";
import { isReceiptPdf, readLocalReceiptPdf } from "@/lib/receipt-pdf";
import { resolveReceiptCategory } from "@/lib/item-categories";
import { mergeReceiptFields } from "@/lib/receipt-ai";
import { MAX_RECEIPT_IMAGES, MAX_RECEIPT_DATA_LENGTH } from "@/lib/receipt-openai";

function ViewPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!URL.createObjectURL) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url ? <img src={url} alt="" className="h-12 w-12 shrink-0 rounded border object-contain" /> : null;
}

type Props = {
  householdId?:string|null;
  onResult: (fields: ScanFields, file: File, text: string, remaining?: ScanFields[], additionalFiles?: File[]) => void;
  disabled?: boolean;
  scanPhotosLocally: boolean;
  onPendingChange?: (pending: boolean) => void;
};

/** Scanner de justificatif : ticket photographié, capture d'écran ou facture PDF. */
export function ReceiptScanner({ householdId,onResult, disabled, scanPhotosLocally, onPendingChange }: Props) {
  const active = useRef(true);
  const running = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const pdf = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [views, setViews] = useState<File[]>([]);
  useEffect(() => {
    onPendingChange?.(busy || collecting);
    return () => onPendingChange?.(false);
  }, [busy, collecting, onPendingChange]);
  const [progress, setProgress] = useState(0);
  const [extracted, setExtracted] = useState<string | null>(null);
  const [filled, setFilled] = useState<string | null>(null);
  const [detected, setDetected] = useState<[string, string][] | null>(null);
  const extractAi = useServerFn(extractReceiptWithAi);
  const getOpenAi = useServerFn(getOpenAiReceiptAvailability);
  const analyzeOpenAi = useServerFn(analyzeReceiptWithOpenAi);
  const [openAiAvailable, setOpenAiAvailable] = useState<boolean | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const statusRef = useRef(getOpenAi);
  statusRef.current = getOpenAi;
  useEffect(() => {
    let current = true;
    void statusRef.current().then(result => {
      if (current) setOpenAiAvailable(result.enabled);
    }).catch(() => {
      if (current) setOpenAiAvailable(false);
    });
    return () => { current = false; };
  }, []);
  const canOfferAi = openAiAvailable === true || !scanPhotosLocally;
  const consent = useReceiptAiConsent(canOfferAi);
  const usePilot = openAiAvailable === true && consent.granted;
  const inputDisabled = busy || disabled || openAiAvailable === null;

  function describe(fields: ScanFields): [string, string][] {
    const fr = (d?: string) => d && d.split("-").reverse().join("/");
    return ([
      ["Objet", fields.name], ["Marque", fields.brand], ["Magasin", fields.store],
      ["Date d'achat", fr(fields.purchase_date)], ["N° de facture", fields.invoice_number], ["N° de commande", fields.purchase_order_number], ["N° facture / commande", fields.invoice_number || fields.purchase_order_number ? undefined : fields.order_number],
      ["Date de facture", fr(fields.order_date)], ["Prix", fields.price && `${fields.price.replace(".", ",")} €`],
      ["Catégorie", fields.category], ["Modèle", fields.model], ["Référence produit", fields.product_reference], ["N° de série", fields.serial_number],
      ["État", fields.condition], ["Garantie magasin", fields.store_warranty_years && `${fields.store_warranty_years} an(s)`],
      ["Garantie de marque", fields.brand_warranty_years && `${fields.brand_warranty_years} an(s)`],
      ["Garantie constructeur", fields.constructor_warranty_years && `${fields.constructor_warranty_years} an(s)`],
      ["Extension de garantie", fields.extension_warranty_years && `${fields.extension_warranty_years} an(s)`],
    ] as [string, string | undefined][]).filter((x): x is [string, string] => !!x[1]);
  }

  async function tryAi(file: File): Promise<ScanFields | null> {
    try {
      const dataUrl = isReceiptPdf(file) ? await toDataUrl(new Blob([file], { type: "application/pdf" })) : await shrinkImage(file);
      if (dataUrl.length > 8_000_000) return null;
      if(!householdId) throw new Error("Choisissez un foyer.");
      const r = await extractAi({ data: { householdId,dataUrl, filename: file.name } });
      return r.fields && Object.keys(r.fields).length ? r.fields : null;
    } catch {
      return null;
    }
  }

  function clearInputs() {
    for (const r of [camera, gallery, pdf]) if (r.current) r.current.value = "";
  }

  function selectViews(list: FileList | null) {
    const selected = Array.from(list ?? []);
    if (!selected.length) return;
    if (!collecting) return void handle(selected);
    clearInputs();
    if (views.length + selected.length > MAX_RECEIPT_IMAGES || selected.some(isReceiptPdf)) {
      setScanError("Choisissez au maximum 5 photos du même ticket.");
      return;
    }
    setScanError(null);
    setViews([...views, ...selected]);
  }

  async function handle(list: FileList | readonly File[] | null) {
    const files = Array.from(list ?? []);
    const file = files[0];
    if (!file || running.current || disabled || openAiAvailable === null) return;
    if (files.length > MAX_RECEIPT_IMAGES || (files.length > 1 && files.some(isReceiptPdf))) {
      setFailedFiles([]);
      setScanError("Sélectionnez un PDF ou jusqu’à 5 images du même justificatif.");
      clearInputs();
      return;
    }
    running.current = true;
    setBusy(true);
    setProgress(0);
    setExtracted(null);
    setFilled(null);
    setDetected(null);
    setScanError(null);
    setFailedFiles([]);

    const isPdf = isReceiptPdf(file);
    try {
      if (usePilot) {
        try{
          const dataUrls: string[] = [];
          for (const source of files) {
            dataUrls.push(isPdf ? await toDataUrl(new Blob([source], {type:"application/pdf"})) : await prepareOpenAiImage(source, Math.floor(MAX_RECEIPT_DATA_LENGTH / files.length)));
          }
          if(!active.current)return;
          if(dataUrls.reduce((sum,url)=>sum+url.length,0)>MAX_RECEIPT_DATA_LENGTH){
            setFailedFiles(files);
            setScanError("Les captures sont trop lourdes. Sélectionnez moins de pages ou des images plus légères.");
            return;
          }
          const result=await analyzeOpenAi({data:files.length===1?{dataUrl:dataUrls[0]!}:{dataUrls}});
          if(!active.current)return;
          if(result.items.length && result.items[0]){
            const [first,...remaining]=result.items;
            if(files.length===1)onResult(first,file,"",remaining);
            else onResult(first,file,"",remaining,files.slice(1));
            setDetected(describe(first));
            setFilled("Vérifiez les informations détectées avant l’enregistrement." + (result.warning ? " " + result.warning : ""));
            return;
          }
        } catch { /* The same recovery options apply to transport failures. */ }
        if (active.current) {
          setFailedFiles(files);
          setScanError("Impossible de lire ce justificatif automatiquement. Vous pouvez réessayer ou compléter la fiche à la main.");
        }
        return;
      }
      let text = "";
      const alternate: string[] = [];
      let partialPdf = false;
      if (isPdf) {
        try { const result = await readLocalReceiptPdf(file); text = result.text; partialPdf = result.incomplete; } catch { partialPdf = true; }
      }
      // Analyze locally first so a recognizable multi-item invoice never becomes one AI-selected article.
      if (!isPdf) {
        if (files.length === 1) {
          try { text = await readReceiptText(file, setProgress); } catch { /* optional fallback below */ }
        } else {
          const pages: string[] = [];
          // Sequentially release each OCR worker before decoding the next mobile photo.
          for (const [i, source] of files.entries()) {
            if (!active.current) return;
            try {
              pages.push(await readReceiptText(source, n => setProgress(Math.round((100 * i + n) / files.length)), other => alternate.push(other)));
            } catch { pages.push(""); }
          }
          if (!active.current) return;
          text = joinReceiptViews(pages);
          if (pages.some(page => !page.trim())) setScanError("Au moins une photo est illisible. Toutes les photos restent jointes. Vérifiez la fiche.");
        }
      }
      if (!active.current) return;
      const multiple = text ? parseReceiptItems(text, alternate.join("\n")) : [];
      if (multiple.length > 1 && multiple[0]) {
        const [first, ...remaining] = multiple;
        if (files.length > 1) onResult(first!, file, text, remaining, files.slice(1));
        else onResult(first!, file, text, remaining);
        setDetected(describe(first!));
        setFilled(multiple.length + " articles reconnus. Vérifiez et enregistrez chaque fiche à tour de rôle.");
        setExtracted(text.slice(0, 1500));
        return;
      }
      const localFields = text ? parseReceipt(text) : {};
      // Free/local mode must not consume AI credits, including for a PDF.
      const needsAi = files.length === 1 && consent.granted && !openAiAvailable && !scanPhotosLocally && (!isPdf || partialPdf || !localFields.name || !localFields.purchase_date || !localFields.category || !localFields.store || !localFields.brand || !localFields.model || !localFields.product_reference || !localFields.order_number);
      const ai = needsAi ? await tryAi(file) : null;
      if (!active.current) return;
      if (ai) {
        const combined = mergeReceiptFields(localFields, ai);
        if (combined.name) combined.name = shortenProductTitle(combined.name);
        const aiCategory = resolveReceiptCategory(combined);
        const fields: ScanFields = aiCategory ? { ...combined, category: aiCategory } : { ...combined };
        onResult(fields, file, text);
        setDetected(describe(fields));
        setFilled("Informations détectées — vérifiez-les avant l’enregistrement.");
        return;
      }
      const raw = localFields;
      const localCategory = resolveReceiptCategory(raw);
      const fields: ScanFields = localCategory ? { ...raw, category: localCategory } : { ...raw };
      if (files.length > 1) onResult(fields, file, text, [], files.slice(1));
      else onResult(fields, file, text);
      if (text.trim()) setExtracted(text.slice(0, 1500));
      const parts = describe(fields);
      setDetected(parts.length ? parts : null);
      setFilled(!isPdf && !fields.name
        ? (text.trim() ? "Lecture partielle. " : "Lecture impossible. ") +
          "Objet non identifié. Recadrez la photo sur le ticket, à plat et bien éclairé, ou complétez la fiche à la main."
        : parts.length
        ? (partialPdf ? "Lecture partielle du PDF — vérifiez toutes les informations avant l’enregistrement." : "Informations détectées — vérifiez-les avant l’enregistrement.")
        : isPdf
          ? "PDF sélectionné : lecture automatique indisponible. Complétez la fiche ; le PDF sera joint lors de l’enregistrement."
          : "Photo sélectionnée : aucun texte reconnu. Complétez la fiche à la main.");
    } catch {
      if (!active.current) return;
      if (files.length > 1) onResult({}, file, "", [], files.slice(1));
      else onResult({}, file, "");
      toast.error("Lecture impossible. Le justificatif reste sélectionné ; complétez la fiche.");
      setFilled("Lecture impossible : complétez la fiche à la main.");
    } finally {
      running.current = false;
      if(active.current){setBusy(false); clearInputs();}
    }
  }

  return (
    <div className="rounded-lg border border-dashed p-3">
      <p className="text-sm font-medium">Scanner un justificatif</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {openAiAvailable === null
          ? "Préparation du scanner…"
          : (usePilot || (!scanPhotosLocally && consent.granted))
            ? "Analyse IA activée. Vérifiez les informations détectées."
            : "Les justificatifs compatibles sont lus sur votre appareil."}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={inputDisabled || views.length >= MAX_RECEIPT_IMAGES} onClick={() => camera.current?.click()}>
          <Camera className="h-4 w-4" />{collecting ? "Prendre une photo" : "Ticket"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={inputDisabled || views.length >= MAX_RECEIPT_IMAGES} onClick={() => gallery.current?.click()}>
          <ImageIcon className="h-4 w-4" />Galerie
        </Button>
        {!collecting && <Button type="button" size="sm" variant="outline" disabled={inputDisabled} onClick={() => pdf.current?.click()}>
          <FileText className="h-4 w-4" />Facture PDF
        </Button>}
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" disabled={inputDisabled} hidden onChange={(e) => selectViews(e.target.files)} aria-label="Scanner un ticket de caisse" />
      <input ref={gallery} type="file" accept="image/*" multiple disabled={inputDisabled} hidden onChange={(e) => selectViews(e.target.files)} aria-label="Choisir une capture dans la galerie" />
      <input ref={pdf} type="file" accept="application/pdf,.pdf" disabled={inputDisabled} hidden onChange={(e) => handle(e.target.files)} aria-label="Ajouter une facture PDF" />
      {!collecting ? (
        <button type="button" className="mt-2 py-2 text-sm underline underline-offset-4" disabled={inputDisabled}
          onClick={() => { setCollecting(true); setFailedFiles([]); setScanError(null); }}>
          Ticket long · Plusieurs photos
        </button>
      ) : (
        <div className="mt-2 space-y-2 text-sm">
          <p>Photographiez le même ticket de haut en bas. Cadrez l’enseigne, les articles avec leurs prix, puis la date et le numéro.</p>
          <p role="status">{views.length} / {MAX_RECEIPT_IMAGES} photos</p>
          {views.map((view, i) => <div key={i} className="flex items-center justify-between gap-2">
            <ViewPreview file={view} />
            <span className="min-w-0 flex-1 truncate">{i + 1}. {view.name}</span>
            <Button type="button" variant="ghost" size="sm" aria-label={`Retirer la photo ${i+1}`}
              onClick={() => { setViews(views.filter((_, n) => n !== i)); setScanError(null); }}>Retirer</Button>
          </div>)}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={inputDisabled || !views.length} onClick={() => {
              setCollecting(false); setViews([]); void handle(views);
            }}>Lire le ticket</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => {
              setViews([]); setCollecting(false); setScanError(null);
            }}>Annuler</Button>
          </div>
        </div>
      )}
      {scanError && !busy && (
        <div className="mt-2 space-y-2 rounded-md border p-3 text-sm">
          <p role="alert">{scanError}</p>
          {failedFiles.length > 0 && <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={inputDisabled} onClick={() => void handle(failedFiles)}>Réessayer</Button>
            <Button type="button" variant="ghost" size="sm" disabled={inputDisabled} onClick={() => {
              const [first, ...others] = failedFiles;
              if (!first) return;
              onResult({}, first, "", [], others);
              setFailedFiles([]);
              setScanError(null);
              setFilled("Justificatif joint. Complétez la fiche à la main.");
            }}>Compléter la fiche</Button>
          </div>}
        </div>
      )}
      {busy && <p role="status" className="mt-2 text-sm text-muted-foreground">{usePilot ? "Analyse intelligente en cours…" : "Lecture locale du justificatif…"}{progress ? ` ${progress} %` : ""}</p>}
      {filled && !busy && <p role="status" className={detected?.some(([label]) => label === "Objet")
        ? "mt-2 text-sm text-success" : "mt-2 text-sm font-medium text-foreground"}>{filled}</p>}
      {detected && !busy && (
        <dl aria-label="Informations détectées" className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md bg-muted/60 p-2 text-sm">
          {detected.map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words font-medium">{v}</dd></div>
          ))}
        </dl>
      )}
      {extracted && !busy && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">Voir le texte lu</summary>
          <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs">{extracted}</pre>
        </details>
      )}
    </div>
  );
}

function toDataUrl(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

/** Réduit la photo (1600 px max) pour l'envoyer rapidement à la lecture intelligente. */
async function shrinkImage(file: File, maxDimension = 1600, quality = 0.85): Promise<string> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, maxDimension / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL("image/jpeg", quality);
  } catch {
    return toDataUrl(file);
  }
}

/** Retain original supported screenshots whenever they fit the existing request limit. */
async function prepareOpenAiImage(file: File, maxLength = MAX_RECEIPT_DATA_LENGTH): Promise<string> {
  if (/^image\/(?:jpeg|png|webp)$/.test(file.type) && Math.ceil(file.size / 3) * 4 + 64 <= maxLength) {
    return toDataUrl(file);
  }
  let result = await shrinkImage(file, 3200, 0.93);
  if (result.length > maxLength) result = await shrinkImage(file, 2400, 0.9);
  if (result.length > maxLength) result = await shrinkImage(file, 1800, 0.85);
  return result;
}
