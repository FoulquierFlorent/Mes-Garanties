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

type Props = {
  onResult: (fields: ScanFields, file: File, text: string, remaining?: ScanFields[], additionalFiles?: File[]) => void;
  disabled?: boolean;
  scanPhotosLocally: boolean;
};

/** Scanner de justificatif : ticket photographié, capture d'écran ou facture PDF. */
export function ReceiptScanner({ onResult, disabled, scanPhotosLocally }: Props) {
  const active = useRef(true);
  const running = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const pdf = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [extracted, setExtracted] = useState<string | null>(null);
  const [filled, setFilled] = useState<string | null>(null);
  const [detected, setDetected] = useState<[string, string][] | null>(null);
  const extractAi = useServerFn(extractReceiptWithAi);
  const getOpenAi = useServerFn(getOpenAiReceiptAvailability);
  const analyzeOpenAi = useServerFn(analyzeReceiptWithOpenAi);
  const [openAiAvailable,setOpenAiAvailable]=useState(false);
  const [openAiConsent,setOpenAiConsent]=useState(false);
  const [openAiStatus,setOpenAiStatus]=useState("checking");
  const [openAiError,setOpenAiError]=useState<string|null>(null);
  const [openAiUsage,setOpenAiUsage]=useState<{input:number;output:number;cached:number}|null>(null);
  const statusRef=useRef(getOpenAi);
  statusRef.current=getOpenAi;
  useEffect(()=>{
    let active=true;
    void statusRef.current().then(result=>{if(active){setOpenAiAvailable(result.enabled);setOpenAiStatus(result.reason ?? (result.enabled?"ready":"configuration"));}}).catch(()=>{if(active)setOpenAiStatus("connection");});
    return ()=>{active=false;};
  },[]);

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
      const r = await extractAi({ data: { dataUrl, filename: file.name } });
      if (r.error) toast.message(r.error);
      return r.fields && Object.keys(r.fields).length ? r.fields : null;
    } catch {
      return null;
    }
  }

  function clearInputs() {
    for (const r of [camera, gallery, pdf]) if (r.current) r.current.value = "";
  }

  async function handle(list: FileList | null) {
    const files = Array.from(list ?? []);
    const file = files[0];
    if (!file || running.current) return;
    if (files.length > MAX_RECEIPT_IMAGES || (files.length > 1 && (!openAiAvailable || !openAiConsent || files.some(isReceiptPdf)))) {
      setOpenAiError("Sélectionnez jusqu’à 5 captures du même justificatif avec OpenAI activé, ou un seul fichier en lecture locale.");
      clearInputs();
      return;
    }
    running.current = true;
    setBusy(true);
    setProgress(0);
    setExtracted(null);
    setFilled(null);
    setDetected(null);
    setOpenAiError(null);
    setOpenAiUsage(null);

    const isPdf = isReceiptPdf(file);
    try {
      if(openAiAvailable && openAiConsent){
        try{
          const dataUrls: string[] = [];
          for (const source of files) {
            dataUrls.push(isPdf ? await toDataUrl(new Blob([source], {type:"application/pdf"})) : await prepareOpenAiImage(source, Math.floor(MAX_RECEIPT_DATA_LENGTH / files.length)));
          }
          if(!active.current)return;
          if(dataUrls.reduce((sum,url)=>sum+url.length,0)>MAX_RECEIPT_DATA_LENGTH){
            setOpenAiError("Les captures sont trop lourdes. Sélectionnez moins de pages ou des images plus légères.");
            return;
          }
          const result=await analyzeOpenAi({data:files.length===1?{dataUrl:dataUrls[0]!,consent:true}:{dataUrls,consent:true}});
          if(!active.current)return;
          setOpenAiUsage(result.usage ?? null);
          if(result.items.length && result.items[0]){
            const [first,...remaining]=result.items;
            if(files.length===1)onResult(first,file,"",remaining);
            else onResult(first,file,"",remaining,files.slice(1));
            setDetected(describe(first));
            setFilled("Analyse OpenAI — "+result.items.length+" article(s). Vérifiez les informations avant l’enregistrement."+(result.warning?" "+result.warning:""));
            return;
          }
          setOpenAiError(result.error ?? "OpenAI n’a retourné aucun article.");
          return;
        }catch{setOpenAiError("La demande OpenAI a échoué. Vérifiez la connexion ou le format du document.");return;}
      }
      let text = "";
      let partialPdf = false;
      if (isPdf) {
        try { const result = await readLocalReceiptPdf(file); text = result.text; partialPdf = result.incomplete; } catch { partialPdf = true; }
      }
      // Analyze locally first so a recognizable multi-item invoice never becomes one AI-selected article.
      if (!isPdf) {
        try { text = await readReceiptText(file, setProgress); } catch { /* paid AI may still be available */ }
      }
      if (!active.current) return;
      const multiple = text ? parseReceiptItems(text) : [];
      if (multiple.length > 1 && multiple[0]) {
        const [first, ...remaining] = multiple;
        onResult(first!, file, text, remaining);
        setDetected(describe(first!));
        setFilled(multiple.length + " articles reconnus. Vérifiez et enregistrez chaque fiche à tour de rôle.");
        setExtracted(text.slice(0, 1500));
        return;
      }
      const localFields = text ? parseReceipt(text) : {};
      // Free/local mode must not consume AI credits, including for a PDF.
      const needsAi = !openAiAvailable && !scanPhotosLocally && (!isPdf || partialPdf || !localFields.name || !localFields.purchase_date || !localFields.category || !localFields.store || !localFields.brand || !localFields.model || !localFields.product_reference || !localFields.order_number);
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
      onResult(fields, file, text);
      if (text.trim()) setExtracted(text.slice(0, 1500));
      const parts = describe(fields);
      setDetected(parts.length ? parts : null);
      setFilled(parts.length
        ? (partialPdf ? "Lecture partielle du PDF — vérifiez toutes les informations avant l’enregistrement." : "Informations détectées — vérifiez-les avant l’enregistrement.")
        : isPdf
          ? "PDF sélectionné : lecture automatique indisponible. Complétez la fiche ; le PDF sera joint lors de l’enregistrement."
          : "Photo sélectionnée : aucun texte reconnu. Complétez la fiche à la main.");
    } catch {
      if (!active.current) return;
      onResult({}, file, "");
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
        {scanPhotosLocally
          ? "Les photos et les PDF compatibles sont lus sur votre appareil. Vérifiez les informations détectées avant de les enregistrer."
          : "La lecture intelligente extrait les informations des photos et des factures PDF. Vérifiez-les avant l’enregistrement."}
      </p>
      <p className="mt-2 text-xs" role="status">OpenAI : {({
        checking:"vérification de la connexion…",ready:"disponible — cochez la case pour l’utiliser",
        configuration:"configuration serveur incomplète",environment:"non activé sur cet environnement",
        session:"session non reconnue — reconnectez-vous",verification:"adresse e-mail non confirmée",
        account:"compte non autorisé pour cet essai",connection:"connexion au serveur impossible"
      } as Record<string,string>)[openAiStatus] ?? "indisponible"}</p>
      {openAiAvailable && <label className="mt-3 flex items-start gap-2 rounded-md border p-3 text-sm">
        <input type="checkbox" className="mt-1" checked={openAiConsent} disabled={busy||disabled} onChange={e=>setOpenAiConsent(e.target.checked)} />
        <span><strong>Analyser avec OpenAI (essai)</strong><span className="mt-1 block text-xs text-muted-foreground">Le justificatif sera transmis à OpenAI pour en extraire les informations. Décochez pour conserver la lecture locale. Vérifiez le résultat avant de l’enregistrer.</span></span>
      </label>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={() => camera.current?.click()}>
          <Camera className="h-4 w-4" />Ticket
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={() => gallery.current?.click()}>
          <ImageIcon className="h-4 w-4" />Galerie
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || disabled} onClick={() => pdf.current?.click()}>
          <FileText className="h-4 w-4" />Facture PDF
        </Button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => handle(e.target.files)} aria-label="Scanner un ticket de caisse" />
      <input ref={gallery} type="file" accept="image/*" multiple={openAiAvailable && openAiConsent} hidden onChange={(e) => handle(e.target.files)} aria-label="Choisir une capture dans la galerie" />
      <input ref={pdf} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => handle(e.target.files)} aria-label="Ajouter une facture PDF" />
      {openAiAvailable && openAiConsent && <p className="mt-1 text-xs text-muted-foreground">Galerie : sélectionnez de 1 à 5 captures du même justificatif. Elles seront analysées ensemble et jointes à la fiche.</p>}
      {openAiError && !busy && <p role="alert" className="mt-2 rounded-md border border-destructive p-3 text-sm text-destructive">Échec OpenAI : {openAiError} Aucun résultat local n’a été substitué. Réessayez ou décochez la case pour utiliser le scanner local.</p>}
      {busy && <p role="status" className="mt-2 text-sm text-muted-foreground">{openAiAvailable && openAiConsent ? "Analyse OpenAI en cours…" : "Lecture locale du justificatif…"}{progress ? ` ${progress} %` : ""}</p>}
      {openAiUsage && !busy && <p className="mt-2 text-xs text-muted-foreground">Consommation OpenAI : {openAiUsage.input} tokens en entrée, {openAiUsage.output} en sortie{openAiUsage.cached ? " (dont "+openAiUsage.cached+" en cache côté entrée)" : ""}. Consultez OpenAI Platform pour le montant facturé.</p>}
      {filled && !busy && <p className="mt-2 text-sm text-success">{filled}</p>}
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
