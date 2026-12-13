import { useReceiptAiConsent } from "@/hooks/useReceiptAiConsent";
import { ReceiptAiPreference } from "@/components/ReceiptAiPreference";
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
import { decideReceiptRemote } from "@/lib/receipt-cost-policy";
import { createReceiptAnalysisMemory, fingerprintPreparedReceipt } from "@/lib/receipt-analysis-memory";
import { getReceiptAiConsent } from "@/lib/receipt-ai-consent.functions";
import { supabase } from "@/integrations/supabase/client";

type Props = {
  onResult: (fields: ScanFields, file: File, text: string, remaining?: ScanFields[], additionalFiles?: File[]) => void;
  disabled?: boolean;
  scanPhotosLocally: boolean;
};

/** Scanner de justificatif : ticket photographié, capture d'écran ou facture PDF. */
export function ReceiptScanner({ onResult, disabled, scanPhotosLocally }: Props) {
  const active = useRef(true);
  const running = useRef(false);
  const memory = useRef(createReceiptAnalysisMemory());
  const scanEpoch = useRef(0);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; scanEpoch.current++; memory.current.invalidate(); };
  }, []);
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
  const verifyConsent = useServerFn(getReceiptAiConsent);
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
  const ordinaryRemoteAllowed = consent.granted && openAiAvailable === false && !scanPhotosLocally;
  const [deepRead, setDeepRead] = useState(false);
  const remoteAllowed = useRef(ordinaryRemoteAllowed);
  remoteAllowed.current = ordinaryRemoteAllowed;
  useEffect(() => {
    if (!ordinaryRemoteAllowed) memory.current.invalidate();
  }, [ordinaryRemoteAllowed]);
  useEffect(() => {
    // No network work inside the Supabase auth event callback. Clear prior
    // account results synchronously; late responses cannot reach this form.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "INITIAL_SESSION") return;
      memory.current.invalidate();
      if (event === "TOKEN_REFRESHED") return;
      scanEpoch.current++;
      setDetected(null); setExtracted(null); setFilled(null);
      setScanError(null); setFailedFiles([]); setDeepRead(false);
    });
    return () => subscription.unsubscribe();
  }, []);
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

  async function tryAi(file: File, force: boolean, current: () => boolean): Promise<{ fields: ScanFields; reused: boolean } | null> {
    try {
      if (!current() || !remoteAllowed.current) return null;
      const generation = memory.current.generation();
      const session = await supabase.auth.getSession();
      const original = session.data.session;
      if (session.error || !original?.user.id || !original.access_token) return null;
      const sameSession = async () => {
        if (!current() || !remoteAllowed.current || memory.current.generation() !== generation) return false;
        const latest = await supabase.auth.getSession();
        return !latest.error && latest.data.session?.user.id === original.user.id &&
          latest.data.session?.access_token === original.access_token &&
          current() && remoteAllowed.current && memory.current.generation() === generation;
      };
      const pdfInput = isReceiptPdf(file);
      const dataUrl = pdfInput ? await toDataUrl(new Blob([file], { type: "application/pdf" })) : await shrinkImage(file);
      if (dataUrl.length > 8_000_000 || !await sameSession()) return null;
      const key = await fingerprintPreparedReceipt(dataUrl);
      if (!await sameSession()) return null;
      if (key && force) memory.current.forget(original.user.id, key);
      const previous = key && !force ? memory.current.get(original.user.id, key, generation) : null;
      if (previous) {
        // Fresh server consent is required even for the local memory hit.
        if (await verifyConsent() !== true || !await sameSession()) {
          memory.current.invalidate();
          return null;
        }
        return { fields: previous, reused: true };
      }
      const r = await extractAi({ data: { dataUrl, filename: pdfInput ? "justificatif.pdf" : "justificatif" } });
      if (!await sameSession() || !r.fields || !Object.keys(r.fields).length) return null;
      if (key && !r.error) memory.current.put(original.user.id, key, generation, r.fields);
      return { fields: r.fields, reused: false };
    } catch { return null; }
  }

  function clearInputs() {
    for (const r of [camera, gallery, pdf]) if (r.current) r.current.value = "";
  }

  async function handle(list: FileList | readonly File[] | null) {
    const files = Array.from(list ?? []);
    const file = files[0];
    if (!file || running.current || disabled || openAiAvailable === null) return;
    if (files.length > MAX_RECEIPT_IMAGES || (files.length > 1 && (!usePilot || files.some(isReceiptPdf)))) {
      setFailedFiles([]);
      setScanError(usePilot ? "Sélectionnez un PDF ou jusqu’à 5 images du même justificatif." : "Sélectionnez un fichier à la fois pour la lecture sur cet appareil.");
      clearInputs();
      return;
    }
    const epoch = scanEpoch.current;
    const current = () => active.current && scanEpoch.current === epoch;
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
          if(!current())return;
          if(dataUrls.reduce((sum,url)=>sum+url.length,0)>MAX_RECEIPT_DATA_LENGTH){
            setFailedFiles(files);
            setScanError("Les captures sont trop lourdes. Sélectionnez moins de pages ou des images plus légères.");
            return;
          }
          const result=await analyzeOpenAi({data:files.length===1?{dataUrl:dataUrls[0]!}:{dataUrls}});
          if(!current())return;
          if(result.items.length && result.items[0]){
            const [first,...remaining]=result.items;
            if(files.length===1)onResult(first,file,"",remaining);
            else onResult(first,file,"",remaining,files.slice(1));
            setDetected(describe(first));
            setFilled("Vérifiez les informations détectées avant l’enregistrement." + (result.warning ? " " + result.warning : ""));
            return;
          }
        } catch { /* The same recovery options apply to transport failures. */ }
        if (current()) {
          setFailedFiles(files);
          setScanError("Impossible de lire ce justificatif automatiquement. Vous pouvez réessayer ou compléter la fiche à la main.");
        }
        return;
      }
      let text = "";
      let partialPdf = false;
      if (isPdf) {
        try { const result = await readLocalReceiptPdf(file); text = result.text; partialPdf = result.incomplete; } catch { partialPdf = true; }
      }
      // Analyze locally first so a recognizable multi-item invoice never becomes one AI-selected article.
      if (!isPdf) {
        try { text = await readReceiptText(file, value => { if (current()) setProgress(value); }); } catch { /* paid AI may still be available */ }
      }
      if (!current()) return;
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
      // The ordinary paid scanner uses a conservative local-first policy.
      // Keep the explicit OpenAI pilot and the recognized multi-item path above.
      const decision = decideReceiptRemote({ allowed: ordinaryRemoteAllowed && remoteAllowed.current, requested: deepRead, fields: localFields, text, partialPdf });
      const ai = decision === "requested" || decision === "incomplete" ? await tryAi(file, decision === "requested", current) : null;
      if (!current()) return;
      if (ai) {
        const combined = mergeReceiptFields(localFields, ai.fields);
        if (combined.name) combined.name = shortenProductTitle(combined.name);
        const aiCategory = resolveReceiptCategory(combined);
        const fields: ScanFields = aiCategory ? { ...combined, category: aiCategory } : { ...combined };
        onResult(fields, file, text);
        setDetected(describe(fields));
        setFilled(ai.reused ? "Analyse précédente réutilisée sur ce justificatif. Aucun nouvel appel à l’IA ; vérifiez les informations." : "Informations détectées — vérifiez-les avant l’enregistrement.");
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
        ? (partialPdf ? "Lecture partielle du PDF — vérifiez toutes les informations avant l’enregistrement." : decision === "local_sufficient" ? "Lecture locale suffisante pour préremplir cette fiche. Aucune analyse distante effectuée ; vérifiez les informations." : "Informations détectées — vérifiez-les avant l’enregistrement.")
        : isPdf
          ? "PDF sélectionné : lecture automatique indisponible. Complétez la fiche ; le PDF sera joint lors de l’enregistrement."
          : "Photo sélectionnée : aucun texte reconnu. Complétez la fiche à la main.");
    } catch {
      if (!current()) return;
      onResult({}, file, "");
      toast.error("Lecture impossible. Le justificatif reste sélectionné ; complétez la fiche.");
      setFilled("Lecture impossible : complétez la fiche à la main.");
    } finally {
      running.current = false;
      if(active.current){setBusy(false); setDeepRead(false); clearInputs();}
    }
  }

  return (
    <div className="rounded-lg border border-dashed p-3">
      <p className="text-sm font-medium">Scanner un justificatif</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {openAiAvailable === null
          ? "Préparation du scanner…"
          : (usePilot || (!scanPhotosLocally && consent.granted))
            ? "L’analyse à distance est autorisée. Vérifiez les informations détectées avant de les enregistrer."
            : "Les photos et les PDF compatibles sont lus sur votre appareil. Vérifiez les informations détectées avant de les enregistrer."}
      </p>
      {canOfferAi && !consent.granted && <ReceiptAiPreference consent={consent} />}
      {ordinaryRemoteAllowed && <label className="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
        <input type="checkbox" className="mt-0.5" checked={deepRead} disabled={inputDisabled} onChange={(e) => setDeepRead(e.target.checked)} />
        <span>Demander une analyse approfondie du prochain justificatif, même si la lecture locale suffit. Les factures multiarticles reconnues localement restent traitées article par article.</span>
      </label>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={inputDisabled} onClick={() => camera.current?.click()}>
          <Camera className="h-4 w-4" />Ticket
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={inputDisabled} onClick={() => gallery.current?.click()}>
          <ImageIcon className="h-4 w-4" />Galerie
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={inputDisabled} onClick={() => pdf.current?.click()}>
          <FileText className="h-4 w-4" />Facture PDF
        </Button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" disabled={inputDisabled} hidden onChange={(e) => handle(e.target.files)} aria-label="Scanner un ticket de caisse" />
      <input ref={gallery} type="file" accept="image/*" multiple={usePilot} disabled={inputDisabled} hidden onChange={(e) => handle(e.target.files)} aria-label="Choisir une capture dans la galerie" />
      <input ref={pdf} type="file" accept="application/pdf,.pdf" disabled={inputDisabled} hidden onChange={(e) => handle(e.target.files)} aria-label="Ajouter une facture PDF" />
      {usePilot && <p className="mt-1 text-xs text-muted-foreground">Galerie : sélectionnez jusqu’à 5 captures du même justificatif. Elles seront analysées ensemble et jointes à la fiche.</p>}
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
