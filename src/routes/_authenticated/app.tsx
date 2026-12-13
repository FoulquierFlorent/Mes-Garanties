import { useServerFn } from "@tanstack/react-start";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RightBanner } from "@/components/RightBanner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { buildInventoryCsv } from "@/lib/inventory-csv";
import { saveOrShareBlob } from "@/lib/authenticated-download";
import { QUICK_FILTERS, applyQuickFilter, protectedValue, sortByDeadline, type QuickFilter } from "@/lib/deadlines";
import { toast } from "sonner";
import { Plus, Trash2, Bell, CalendarDays, Search, ShieldCheck, MoreHorizontal } from "lucide-react";
import { isArchived, matchesSearch } from "@/lib/deadlines";
import { supabase } from "@/integrations/supabase/client";
import { deleteItemWithFiles } from "@/lib/item-deletion";
import { canAddItem, FREE_ITEM_LIMIT } from "@/lib/plans";
import { itemsQuery, householdQuery, CATEGORIES, CATEGORY_TYPES, RETURN_LABELS, todayISO, fmt, formatPrice } from "@/lib/items";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALERT_OPTIONS, ALERT_PRESETS, type AlertMode, warrantyReminderDate, warrantyEnd, firstYearReminderForItem, selectedAlertKeys, daysLeft, itemWarrantySummaries, WARRANTY_SUMMARY_STATUS, itemWarranties, type AlertKey } from "@/lib/warranty";
import { WarrantyYearSelect } from "@/components/WarrantyYearSelect";
import { itemCoverage, StatusBadge } from "@/components/HouseholdUi";
import { WarrantyMarker } from "@/components/WarrantyMarker";
import { OfficialSources, WarrantyInfo } from "@/components/WarrantyInfo";
import { PhotoPicker, ItemThumbnail } from "@/components/ItemPhotos";
import { ProductPhotoSuggestion } from "@/components/ProductPhotoSuggestion";
import { uploadItemPhotos } from "@/lib/item-photos";
import { confirmCatalogPhotoPersistence } from "@/lib/product-photo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useUserId } from "@/hooks/useUserId";
import { memberBorderClass } from "@/lib/members";
import { categoryImage } from "@/lib/category-images";
import { ReceiptScanner } from "@/components/ReceiptScanner";
import type { ScanFields } from "@/lib/scan";
import { InsuranceExport } from "@/components/InsuranceExport";
import { DocumentBackup } from "@/components/DocumentBackup";
import { DocumentLibrary } from "@/components/DocumentLibrary";
import { TitaneExports } from "@/components/TitaneExports";
import { uploadReceipt } from "@/lib/receipt-upload";
import { ObjectDuplicateCheck } from "@/components/ObjectDuplicateCheck";
import { checkObjectDuplicates } from "@/lib/duplicate-access";
import { CategoryPicker } from "@/components/CategoryPicker";
import { inferProductCategory, resolveReceiptCategory } from "@/lib/item-categories";
import { DEFAULT_LEGAL_CONTEXT, estimateLegalWarranty, type ItemCondition, type LegalContext, type PurchaseCountry, type SellerType } from "@/lib/legal-warranty";

function LegalSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return <div className="space-y-1"><Label className="text-xs text-muted-foreground">{label}</Label>
    <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="h-11 px-3 text-sm"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></div>;
}

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({ meta: [{ title: "Mes objets — Mes garanties" }, { name: "description", content: "Vos objets et leurs garanties." }, { property: "og:title", content: "Mes objets — Mes garanties" }, { property: "og:description", content: "Vos objets et leurs garanties partagés avec votre foyer." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(itemsQuery), context.queryClient.ensureQueryData(householdQuery)]),
  component: AppPage,
});

function AddItem({ householdId, scanPhotosLocally, blocked = false }: { householdId: string | null; scanPhotosLocally: boolean; blocked?: boolean }) {
  const qc = useQueryClient();
  const duplicateUser = useUserId();
  const [category, setCategory] = useState("Autre");
  const [categoryManual, setCategoryManual] = useState(false);
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [f, setF] = useState({ name: "", brand: "", store: "", price: "", purchase_date: todayISO(), order_number: "", order_date: "", warranty_months: 24, description: "" });
  const [alerts, setAlerts] = useState<AlertKey[]>(ALERT_PRESETS.standard);
  const [alertMode, setAlertMode] = useState<AlertMode>("standard");
  const [details, setDetails] = useState<Record<string, { provider: string; start_date: string; conditions: string }>>({});
  const [contracts, setContracts] = useState<Record<string, File>>({});
  const setDetail = (k: string, patch: Partial<{ provider: string; start_date: string; conditions: string }>) => setDetails((d) => ({ ...d, [k]: { provider: "", start_date: "", conditions: "", ...d[k], ...patch } }));
  const [storeYears, setStoreYears] = useState<number | null>(null);
  const [brandYears, setBrandYears] = useState<number | null>(null);
  const [constructorYears, setConstructorYears] = useState<number | null>(null);
  const [extensionYears, setExtensionYears] = useState<number | null>(null);
  const [repairYears, setRepairYears] = useState<number | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const confirmPhoto = useServerFn(confirmCatalogPhotoPersistence);
  const [savedItemId, setSavedItemId] = useState<string | null>(null);
  const [scanFiles, setScanFiles] = useState<File[]>([]);
  const [scanText, setScanText] = useState("");
  const [batch, setBatch] = useState<{ files: File[]; text: string; pending: ScanFields[]; total: number; index: number } | null>(null);
  const [review, setReview] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"scan" | "manuel">("scan");
  const [legal, setLegal] = useState<LegalContext>(DEFAULT_LEGAL_CONTEXT);
  const [legalStart, setLegalStart] = useState("");
  const [defectDiscovery, setDefectDiscovery] = useState("");
  const [defectFile, setDefectFile] = useState<File | null>(null);
  const estimate = estimateLegalWarranty(legal);
  const applyLegal = (next: LegalContext) => { setLegal(next); const e = estimateLegalWarranty(next); setF((prev) => ({ ...prev, warranty_months: e.months ?? 0 })); };
  const yearsOf: Record<string, number | null> = { store: storeYears, brand: brandYears, constructor: constructorYears, extension: extensionYears, repair: repairYears };
  const buildDetails = () => {
    const out: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(details).filter(([k]) => yearsOf[k] !== null).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b.trim()]).filter(([, b]) => b))]));
    out["purchase_context"] = { country: legal.country, seller: legal.seller, condition: legal.condition };
    if (legalStart && f.warranty_months > 0) out["base"] = { start_date: legalStart };
    if (legal.seller === "particulier" && defectDiscovery) out["vices_caches"] = { discovery_date: defectDiscovery };
    return out;
  };
  function applyScan(fields: ScanFields, files: File[], text: string) {
  setScanFiles(files);
  setPhotos([]);
  setAlerts(ALERT_PRESETS.standard);
  setAlertMode("standard");
  setDefectDiscovery("");
  setDefectFile(null);
  setScanText(text);
  setF((prev) => ({
    ...prev,
    name: (fields.name || "").trim().slice(0, 50).trimEnd(),
    brand: fields.brand || "",
    store: fields.store || "",
    purchase_date: fields.purchase_date || "",
    order_number: fields.invoice_number || fields.order_number || fields.purchase_order_number || "",
    order_date: fields.order_date || "",
    price: fields.price || "",
    description: [fields.name && fields.name.trim().length > 50 && "Intitulé complet : " + fields.name.trim(), fields.invoice_number && "N° de facture : " + fields.invoice_number, fields.purchase_order_number && "N° de commande : " + fields.purchase_order_number, fields.model && "Modèle : " + fields.model, fields.product_reference && "Référence produit : " + fields.product_reference, fields.serial_number && "Numéro de série : " + fields.serial_number].filter(Boolean).join("\n"),
    warranty_months: prev.warranty_months,
  }));
  // A new scan replaces old suggestions, but is still fully editable before saving.
  const nextLegal = { ...DEFAULT_LEGAL_CONTEXT, condition: fields.condition ?? DEFAULT_LEGAL_CONTEXT.condition };
  applyLegal(nextLegal);
  setLegalStart("");
  setDetails({});
  setContracts({});
  setStoreYears(fields.store_warranty_years ? Number(fields.store_warranty_years) : null);
  setBrandYears(fields.brand_warranty_years ? Number(fields.brand_warranty_years) : null);
  setConstructorYears(fields.constructor_warranty_years ? Number(fields.constructor_warranty_years) : null);
  setExtensionYears(fields.extension_warranty_years ? Number(fields.extension_warranty_years) : null);
  setRepairYears(null);
  const detectedCategory = resolveReceiptCategory(fields);
  setCategory(detectedCategory ?? "Autre");
  setCategoryManual(false);
  setDetailsOpen(!!(fields.brand || fields.store || fields.price || fields.order_number));
  const missing = [!fields.name && "nom de l’objet", !detectedCategory && "catégorie", !fields.purchase_date && "date d’achat", !fields.order_number && "n° de facture ou de commande", !fields.price && "prix"].filter(Boolean) as string[];
  setReview(missing);
  }
  function advanceBatch() {
    if (!batch?.pending.length) return false;
    const [next, ...pending] = batch.pending;
    if (!next) return false;
    setBatch({ ...batch, pending, index: batch.index + 1 });
    // The same original is attached independently to each confirmed item.
    const nextPurchaseDate = next.purchase_date;
    applyScan({ ...next, ...(nextPurchaseDate ? { purchase_date: nextPurchaseDate } : {}) }, batch.files, batch.text);
    setSavedItemId(null);
    setPhotos([]);
    setAlerts(ALERT_PRESETS.standard);
    setAlertMode("standard");
    setDefectDiscovery("");
    setDefectFile(null);
    return true;
  }
  function resetDraft() {
      setBatch(null);
      setAlerts(ALERT_PRESETS.standard);
      setAlertMode("standard");
      setDetailsOpen(false);
      setStoreYears(null);
      setBrandYears(null);
      setConstructorYears(null);
      setExtensionYears(null);
      setRepairYears(null);
      setDetails({});
      setContracts({});
      setPhotos([]);
      setSavedItemId(null);
      setScanFiles([]);
      setScanText("");
      setReview(null);
      setCategory("Autre");
      setCategoryManual(false);
      setMode("scan");
      setLegal(DEFAULT_LEGAL_CONTEXT);
      setLegalStart(""); setDefectDiscovery(""); setDefectFile(null);
      setF({ name: "", brand: "", store: "", price: "", purchase_date: todayISO(), order_number: "", order_date: "", warranty_months: 24, description: "" });
  }
  const m = useMutation({
    mutationFn: async () => {
      let attachmentWarning = false;
      let itemId = savedItemId;
      if (!itemId) {
        if (!f.name.trim() || !f.purchase_date) throw new Error("receipt_fields_required");
        if (f.name.trim().length > 50) throw new Error("item_name_too_long");
        const { data, error } = await supabase.from("items").insert({ ...f, order_number: f.order_number.trim() || null, order_date: f.order_date || null, price: f.price.trim() ? Number(f.price.replace(",", ".")) : null, alerts, category, household_id: householdId, store_warranty_years: storeYears, brand_warranty_years: brandYears, constructor_warranty_years: constructorYears, extension_warranty_years: extensionYears, repair_warranty_years: repairYears, warranty_details: buildDetails() }).select("id").single();
        if (error) throw error;
        itemId = data.id;
        setSavedItemId(itemId);
        const wd = buildDetails() as Record<string, Record<string, string>>;
        for (const [k, file] of Object.entries(contracts)) {
          if (yearsOf[k] === null) continue;
          try {
            const name = await uploadReceipt(itemId, file);
            wd[k] = { ...(wd[k] ?? {}), contract_file: name };
            const { error: detailsError } = await supabase.from("items").update({ warranty_details: wd }).eq("id", itemId);
            if (detailsError) throw detailsError;
          } catch { attachmentWarning = true; toast.error("Un contrat n’a pas pu être joint : ajoutez-le depuis la fiche."); }
        }
        if (defectFile) {
          try {
            await uploadReceipt(itemId, defectFile);
          } catch {
            attachmentWarning = true;
            toast.error("Le justificatif du vice n’a pas pu être joint : ajoutez-le depuis la fiche.");
          }
        }
      }
      // Preserve the saved object and allow retrying its attachment without duplicating it.
      // Only retry attachments which have not yet been uploaded.
      for (let i=0;i<scanFiles.length;i++) {
        const file=scanFiles[i]!;
        try {
          await uploadReceipt(itemId, file, i===0 ? scanText : "");
          setScanFiles(scanFiles.slice(i+1));
          setScanText("");
        } catch {
          throw new Error("receipt_upload_failed");
        }
      }
      const failed = await uploadItemPhotos(itemId, photos);
      setPhotos(failed);
      if (photos.some(file => /^photo-(?:produit|catalogue)\./.test(file.name) && !failed.includes(file))) {
        void confirmPhoto({data:{itemId}}).catch(() => {});
      }
      if (failed.length) throw new Error("photos");
      return { attachmentWarning };
    },
    onSuccess: ({ attachmentWarning }) => {
      qc.invalidateQueries({ queryKey: ["items"] });
      qc.invalidateQueries({ queryKey: ["item-thumbnail"] });
      qc.invalidateQueries({ queryKey: ["item-photos"] });
      if (advanceBatch()) { if (!attachmentWarning) toast.success("Objet ajouté. Vérifiez le suivant."); return; }
      resetDraft();
      setOpen(false);
      if (!attachmentWarning) toast.success("Objet ajouté");
    },
    onError: (error) => {
      qc.invalidateQueries({ queryKey: ["items"] });
      if (error.message === "receipt_upload_failed") { setDetailsOpen(true); toast.error("Objet enregistré, mais justificatif non joint. Réessayez l’envoi ou ajoutez-le depuis la fiche."); } else if (error.message === "receipt_fields_required") { toast.error("Renseignez le nom de l’objet et la date d’achat avant de l’enregistrer."); } else if (error.message === "item_name_too_long") { toast.error("Le nom doit contenir au maximum 50 caractères."); } else if (error.message === "photos") { setDetailsOpen(true); toast.error("Objet enregistré, mais certaines photos ont échoué. Réessayez l’envoi ou fermez pour les ajouter plus tard."); } else { toast.error(error.message.includes("free_plan_limit") ? `L’offre Gratuit est limitée à ${FREE_ITEM_LIMIT} objets. Passez à Solo ou Famille pour en ajouter d’autres.` : "Impossible d'ajouter l'objet"); }
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => { if (m.isPending) return; if (!next) resetDraft(); setOpen(next); }}>
      {blocked ? <Button onClick={() => toast.error(`L’offre Gratuit est limitée à ${FREE_ITEM_LIMIT} objets.`, { action: { label: "Voir les offres", onClick: () => { window.location.href = "/tarifs"; } } })}><Plus className="h-4 w-4" />Ajouter un objet</Button> : <DialogTrigger asChild><Button><Plus className="h-4 w-4" />Ajouter un objet</Button></DialogTrigger>}
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-serif text-2xl font-normal">Nouvel objet</DialogTitle></DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div role="tablist" aria-label="Mode d’ajout" className="grid grid-cols-2 rounded-lg bg-muted p-1 text-sm">
            {(["scan", "manuel"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`h-10 rounded-md transition-colors ${mode === k ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}>{k === "scan" ? "Ajout intelligent" : "Ajout manuel"}</button>
            ))}
          </div>
          {mode === "scan" && !batch && <ReceiptScanner
            disabled={m.isPending || savedItemId !== null}
            scanPhotosLocally={scanPhotosLocally}
            onResult={(fields, file, text, remaining = [], additionalFiles = []) => {
              const files = [file, ...additionalFiles];
              setBatch(remaining.length ? { files, text, pending: remaining, total: remaining.length + 1, index: 1 } : null);
              applyScan(fields, files, text);
            }}
          />}
          {batch && <div role="status" className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-medium">Facture multiarticles — objet {batch.index} sur {batch.total}</p>
            <p className="text-muted-foreground">Le justificatif sera joint à chaque objet confirmé. Vérifiez le prix et les garanties de cet article.</p>
            {batch.pending.length > 0 && <p className="text-xs">À suivre : {batch.pending.map((p) => p.name).join(", ")}</p>}
            {batch.pending.length > 0 && !savedItemId && <Button type="button" variant="outline" size="sm" disabled={m.isPending} onClick={() => advanceBatch()}>Ignorer cet article</Button>}
          </div>}
          {scanFiles.length > 1 && <p className="text-xs text-muted-foreground">{scanFiles.length} captures seront jointes à cet objet.</p>}
          {review && !savedItemId && (
            <div role="note" className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm">
              <p className="font-medium">Vérifiez la fiche avant de l’enregistrer</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Les informations lues sur le ticket peuvent contenir des erreurs : corrigez chaque champ si besoin.{review.length ? ` Non trouvé : ${review.join(", ")}.` : ""}</p>
            </div>
          )}
          <fieldset disabled={m.isPending || savedItemId !== null} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-name">Nom</Label>
            <Input id="new-name" className="h-11" maxLength={50} required placeholder="Lave-linge" value={f.name}
              onChange={(e) => {
                const name = e.target.value;
                setF((previous) => ({ ...previous, name }));
                if (!categoryManual) setCategory(inferProductCategory(name) ?? "Autre");
              }}
              onPaste={(e) => {
                const input = e.currentTarget;
                const start = input.selectionStart ?? f.name.length;
                const end = input.selectionEnd ?? start;
                const pasted = e.clipboardData.getData("text").replace(/\s+/g, " ");
                const fullName = (f.name.slice(0, start) + pasted + f.name.slice(end)).trim();
                if (fullName.length <= 50) return;
                e.preventDefault();
                const name = fullName.slice(0, 50).trimEnd();
                setF((previous) => ({ ...previous, name, description: [previous.description, "Intitulé complet : " + fullName].filter(Boolean).join("\n") }));
                if (!categoryManual) setCategory(inferProductCategory(fullName) ?? "Autre");
              }} />
          </div>
          <div className="space-y-1.5"><Label>Catégorie</Label>
            <CategoryPicker category={category} onCategory={(c) => { setCategory(c); setCategoryManual(true); }} name={f.name} onType={(t) => { setCategoryManual(true); setF((prev) => ({ ...prev, name: t.slice(0, 50) })); }} />
            {!categoryManual && category === "Autre" && <p className="text-xs text-muted-foreground">Catégorie non reconnue : vous pouvez la choisir ou conserver « Autre ».</p>}
          </div>
          <div className="space-y-1.5"><Label htmlFor="new-date">Date d'achat</Label><Input id="new-date" className="h-11" type="date" required value={f.purchase_date} onChange={(e) => setF({ ...f, purchase_date: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="new-order">N° de facture ou de commande</Label><Input id="new-order" className="h-11" placeholder="Rempli par le ticket, ou à saisir" value={f.order_number} onChange={(e) => setF({ ...f, order_number: e.target.value })} /></div>
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-2 text-sm font-medium"><WarrantyMarker warrantyKey="base" />Garantie légale de conformité</p>
              <WarrantyInfo warrantyKey="base" />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <LegalSelect label="Pays d’achat" value={legal.country} onChange={(v) => applyLegal({ ...legal, country: v as PurchaseCountry })} options={[["france", "France"], ["ue", "Autre pays UE"], ["hors_ue", "Hors UE"]]} />
              <LegalSelect label="Type d’achat" value={legal.seller} onChange={(v) => applyLegal({ ...legal, seller: v as SellerType })} options={[["pro", "Acheté à un professionnel"], ["particulier", "Acheté à un particulier"], ["cadeau", "Reçu en cadeau"], ["inconnu", "Autre / origine inconnue"]]} />
              <LegalSelect label="État" value={legal.condition} onChange={(v) => applyLegal({ ...legal, condition: v as ItemCondition })} options={[["neuf", "Neuf"], ["occasion", "Occasion"], ["reconditionne", "Reconditionné"]]} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{estimate.certainty !== "applicable" && <span className="font-medium">À vérifier · </span>}{estimate.note}</p>
            {estimate.months === null ? (
              <WarrantyYearSelect id="primary-years" label="Durée confirmée par le justificatif" warrantyKey="base" value={f.warranty_months > 0 ? f.warranty_months / 12 : null} onChange={(y) => setF({ ...f, warranty_months: y === null ? 0 : y * 12 })} />
            ) : estimate.months > 0 ? (
              <p className="text-sm">Garantie légale de conformité : <span className="font-medium">2 ans</span></p>
            ) : null}
            {f.warranty_months > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="legal-start" className="text-xs">{legal.seller === "cadeau" ? "Date de livraison initiale" : "Date de départ (livraison, si plus tardive)"}</Label>
                <Input id="legal-start" className="h-11" type="date" value={legalStart} onChange={(e) => setLegalStart(e.target.value)} />
                <p className="text-xs text-muted-foreground">Fin prévue : {legalStart || f.purchase_date ? new Date(warrantyEnd(legalStart || f.purchase_date, f.warranty_months)).toLocaleDateString("fr-FR") : "renseignez la date d’achat"}</p>
              </div>
            )}
            {legal.seller === "particulier" && <div className="space-y-3 rounded-md border bg-background p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">Garantie des vices cachés</p><WarrantyInfo warrantyKey="vices_caches" /></div>
              <div className="space-y-1.5"><Label htmlFor="defect-discovery" className="text-xs">Date de découverte du vice (si connue)</Label><Input id="defect-discovery" type="date" className="h-11" value={defectDiscovery} onChange={(e) => setDefectDiscovery(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="defect-file" className="text-xs">Justificatif du vice (photo ou PDF)</Label><Input id="defect-file" type="file" accept="image/*,application/pdf" className="h-11" onChange={(e) => setDefectFile(e.target.files?.[0] ?? null)} /></div>
              <p className="text-xs text-muted-foreground">Aucune date d’expiration n’est calculée automatiquement à partir de l’achat.</p>
            </div>}
            <OfficialSources />
          </div>
          </fieldset>
          <div className="min-w-0 space-y-4">
              <fieldset disabled={m.isPending || savedItemId !== null} className="min-w-0 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Marque</Label><Input className="h-11" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label>Magasin</Label><Input className="h-11" value={f.store} onChange={(e) => setF({ ...f, store: e.target.value })} /></div>
                </div>
                <div className="space-y-1.5"><Label>Prix (€, facultatif)</Label><Input className="h-11" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" title="Exemple : 49,90" placeholder="ex. 49,90" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="new-order-date">Date de la facture ou de la commande</Label><Input id="new-order-date" className="h-11" type="date" value={f.order_date} onChange={(e) => setF({ ...f, order_date: e.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="new-description">Descriptif (modèle, référence, numéro de série)</Label><Textarea id="new-description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
                <div className="space-y-4 rounded-lg border p-3">
                  <p className="text-sm font-medium">Garanties supplémentaires</p>
                  {([
                    ["store", "Garantie magasin", storeYears, setStoreYears],
                    ["brand", "Garantie de marque", brandYears, setBrandYears],
                    ["constructor", "Garantie constructeur", constructorYears, setConstructorYears],
                    ["extension", "Extension de garantie", extensionYears, setExtensionYears],
                    ["repair", "Garantie de réparation", repairYears, setRepairYears],
                  ] as const).map(([k, label, val, set]) => (
                    <div key={k} className="space-y-3">
                      <WarrantyYearSelect id={`${k}-years`} label={label} warrantyKey={k} value={val} onChange={set} />
                      {val !== null && <div className="space-y-2 rounded-md border bg-background p-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="space-y-1"><Label htmlFor={`${k}-provider`} className="text-xs">{k === "repair" ? "Réparateur" : "Fournisseur"}</Label><Input id={`${k}-provider`} className="h-11" value={details[k]?.provider ?? ""} onChange={(e) => setDetail(k, { provider: e.target.value })} /></div>
                          <div className="space-y-1"><Label htmlFor={`${k}-start`} className="text-xs">Date de début</Label><Input id={`${k}-start`} type="date" className="h-11" value={details[k]?.start_date ?? ""} onChange={(e) => setDetail(k, { start_date: e.target.value })} /></div>
                        </div>
                        <p className="text-xs text-muted-foreground">Sans date de début, la date d’achat est utilisée.</p>
                        <div className="space-y-1"><Label htmlFor={`${k}-cond`} className="text-xs">Conditions</Label><Textarea id={`${k}-cond`} rows={2} value={details[k]?.conditions ?? ""} onChange={(e) => setDetail(k, { conditions: e.target.value })} /></div>
                        <div className="space-y-1"><Label htmlFor={`${k}-contract`} className="text-xs">Contrat (photo ou PDF)</Label><Input id={`${k}-contract`} type="file" accept="image/*,application/pdf" className="h-11" onChange={(e) => { const file = e.target.files?.[0]; setContracts((c) => { const n = { ...c }; if (file) n[k] = file; else delete n[k]; return n; }); }} /></div>
                      </div>}
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <Label>Alertes</Label>
                  <div role="radiogroup" aria-label="Mode d'alertes" className="grid grid-cols-2 gap-2">
                    {([["standard", "Standard", "1 mois et 1 semaine avant"], ["renforcees", "Renforcées", "6 mois, 3 mois, 1 mois, 1 semaine"], ["personnalisees", "Personnalisées", "À choisir"], ["aucune", "Aucune", "Aucun rappel ni e-mail pour cet objet"]] as const).map(([k, l, d]) => (
                      <button key={k} type="button" role="radio" aria-checked={alertMode === k} onClick={() => { setAlertMode(k); if (k !== "personnalisees") setAlerts(ALERT_PRESETS[k]); }}
                        className={`rounded-lg border p-2.5 text-left text-sm transition-colors ${alertMode === k ? "border-primary bg-secondary" : "bg-background"}`}>
                        <span className="block font-medium">{l}{k === "standard" && <span className="block text-xs font-normal text-muted-foreground">Recommandé</span>}</span>
                        <span className="block text-xs text-muted-foreground">{d}</span>
                      </button>
                    ))}
                  </div>
                  {alertMode === "personnalisees" && ALERT_OPTIONS.map((o) => (
                    <label key={o.key} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={alerts.includes(o.key)} onCheckedChange={(c) => setAlerts(c ? [...alerts, o.key] : alerts.filter((a) => a !== o.key))} />
                      {o.label}
                    </label>
                  ))}
                  <p className="text-xs text-muted-foreground">Le rappel de première année apparaît si les alertes sont activées et que la garantie légale dure plus d’un an. Les autres rappels suivent les échéances. Le délai des e-mails se règle dans Foyer.</p>
                </div>
              </fieldset>
              {!photos.length && !savedItemId && <ProductPhotoSuggestion
                key={JSON.stringify([f.description.split("\n").find(line=>/^Référence produit : /i.test(line)) ?? "",f.brand,f.description.split("\n").find(line=>/^Modèle : /i.test(line)) ?? ""])}
                reference={f.description.split("\n").find(line=>/^Référence produit : /i.test(line))?.replace(/^Référence produit : /i,"").trim() ?? ""}
                brand={f.brand} model={f.description.split("\n").find(line=>/^Modèle : /i.test(line))?.replace(/^Modèle : /i,"").trim() ?? ""}
                localOnly={scanPhotosLocally} scanDerived={scanFiles.length>0} disabled={m.isPending}
                onSelect={(file,source)=>{setPhotos(previous=>[...previous,file]);if(source)setF(previous=>({...previous,description:[previous.description,"Source photo : "+source].filter(Boolean).join("\n")}));}} />}
              <PhotoPicker files={photos} onChange={setPhotos} disabled={m.isPending} />
          </div>
          {duplicateUser && !savedItemId && <ObjectDuplicateCheck
            scopeKey={JSON.stringify([duplicateUser,householdId])}
            draft={{scope:householdId?{kind:"household",id:householdId}:{kind:"personal",id:duplicateUser},name:f.name,brand:f.brand,store:f.store,price:f.price,purchaseDate:f.purchase_date,orderNumber:f.order_number,description:f.description}}
            load={(draft,signal)=>checkObjectDuplicates(duplicateUser,draft,signal)} disabled={m.isPending}/>}
          <div className="safe-area-dialog-actions sticky -bottom-6 -mx-6 border-t bg-background px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <Button className="h-11 w-full" disabled={m.isPending}>{m.isPending ? "Enregistrement…" : savedItemId ? "Réessayer l’envoi des justificatifs" : batch?.pending.length ? "Enregistrer et passer au suivant" : "Enregistrer l’objet"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AppPage() {
  const { data: allItems } = useSuspenseQuery(itemsQuery);
  const { data: household } = useSuspenseQuery(householdQuery);
  const me = useUserId();
  const [cat, setCat] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState<QuickFilter>("tous");
  const [sortDeadline, setSortDeadline] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const today0 = todayISO();
  const filtered = applyQuickFilter(allItems.filter((i) => (!cat || i.category === cat) && matchesSearch(i, query)), quick, today0);
  const items = sortDeadline ? sortByDeadline(filtered, today0) : filtered;
  const value = protectedValue(allItems, today0);
  const usedCats = [...CATEGORIES.filter((c) => allItems.some((i) => i.category === c)), ...Array.from(new Set(allItems.map((i) => i.category))).filter((c) => !CATEGORIES.includes(c))];
  const qc = useQueryClient();
  const today = todayISO();
  const firstYearItems = items.filter((i) => firstYearReminderForItem(i) === today);
  const del = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const res = await deleteItemWithFiles(id);
      if (!res.deleted) {
        const messages = {
          attachments: "Fiche conservée : elle contient des justificatifs ou photos. Téléchargez-les et gérez-les séparément avant de supprimer la fiche.",
          storage_unavailable: "Fiche conservée : impossible de vérifier les documents. Réessayez plus tard.",
          delete_failed: "Impossible de confirmer la suppression de cet objet.",
        } as const;
        toast.error(messages[res.reason]);
        return;
      }
      toast.success("Fiche vide supprimée");
      await qc.invalidateQueries({ queryKey: ["items"] });
    } finally {
      setDeletingId(null);
    }
  };
  const upcoming = items.flatMap((i) => {
    return itemWarranties(i).flatMap((w) => selectedAlertKeys(i.alerts).flatMap((a) => {
      const date = warrantyReminderDate(i, w, a);
      return date ? [{ item: i, label: w.label, date, end: w.end }] : [];
    }))
      .filter((x) => x.date <= today && x.end >= today);
  });

  const activeItems = items.filter((i) => !isArchived(i, today));
  const archivedItems = items.filter((i) => isArchived(i, today));
  const renderItem = (i: (typeof items)[number]) => {
            return (
              <li key={i.id} className={`rounded-xl border-2 bg-card p-3 ${memberBorderClass(i.user_id)}`}>
                <div className="flex items-start gap-3">
                  <ItemThumbnail itemId={i.id} category={i.category} />
                  <div className="min-w-0 flex-1">
                    <Link to="/objet/$id" params={{ id: i.id }} className="font-medium hover:text-accent">{i.name} {i.brand && <span className="text-muted-foreground font-normal">· {i.brand}</span>}</Link>
                    {i.return_status !== "none" && <p className="text-xs text-warning">Retour : {RETURN_LABELS[i.return_status] ?? i.return_status}</p>}
                    <p className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-accent">{i.category}
                      {i.price != null && <span className="ml-2 normal-case tracking-normal text-muted-foreground">· {formatPrice(i.price)}</span>}
                      {household && me && i.user_id !== me && <span className="ml-2 normal-case tracking-normal text-muted-foreground">· ajouté par {household.members.find((m) => m.user_id === i.user_id)?.display_name?.trim() || "un membre"}</span>}
                    </p>
                  </div>
                  {(() => { const c = itemCoverage(i, today); return c.status && <StatusBadge value={c.status} />; })()}
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button variant="ghost" size="icon" aria-label="Supprimer" disabled={deletingId !== null}><Trash2 className="h-4 w-4" /></Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer cette fiche ?</AlertDialogTitle>
                        <AlertDialogDescription>La fiche « {i.name} » ne sera supprimée que si aucun justificatif ni photo n'est associé. Les documents ne sont jamais effacés automatiquement par cette action.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction onClick={() => void del(i.id)}>Supprimer la fiche vide</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
                <div className="mt-2 space-y-1 rounded-md border border-border/60 bg-muted/40 px-2.5 py-2">
                  {itemWarrantySummaries(i, today).map((w) => {
                    const ws = w.status;
                    const d = w.end ? daysLeft(w.end, today) : null;
                    return (
                      <p key={w.key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <WarrantyMarker warrantyKey={w.key} />
                        <span className="min-w-0 flex-1 truncate">{w.label}</span>
                        <span className="flex w-full items-center gap-2 pl-8 sm:w-auto sm:pl-0">
                          <span className="text-muted-foreground tabular-nums">{w.end ? "jusqu’au " + fmt(w.end) : "Sans échéance"}</span>
                          <span className={`inline-flex h-4 shrink-0 items-center rounded-md px-1.5 text-[10px] font-semibold tabular-nums ${ws === "expired" ? "bg-destructive/10 text-destructive" : ws === "soon" ? "bg-warning/10 text-warning" : ws === "active" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                            {ws === "soon" && d !== null ? `${d} j` : WARRANTY_SUMMARY_STATUS[ws]}
                          </span>
                        </span>
                      </p>
                    );
                  })}
                </div>
              </li>
            );
          };

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-5 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-4xl sm:text-5xl">{household ? household.name : "Mes objets"}</h1>
          {household && <p className="mt-2 font-serif text-base italic text-foreground/75">Vos biens comptent. Gardez-en la preuve.</p>}
          {household && <p className="mt-1 text-sm text-muted-foreground">Partagé avec {household.members.length} personne(s)</p>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2"><Button asChild variant="outline" size="icon" aria-label="Calendrier des garanties" title="Calendrier des garanties"><Link to="/calendrier"><CalendarDays /></Link></Button>{allItems.length > 0 && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Plus d’options" title="Plus d’options"><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => { void saveOrShareBlob(new Blob([buildInventoryCsv(allItems, today0)], { type: "text/csv;charset=utf-8" }), `inventaire-garanties-${today0}.csv`, { title: "Inventaire des garanties (CSV)" }); }}>Exporter l’inventaire (CSV)</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}<AddItem householdId={household?.id ?? null} scanPhotosLocally={(household?.plan ?? "gratuit") === "gratuit"} blocked={!canAddItem(household?.plan ?? "gratuit", allItems.length)} /></div>
      </div>
      {allItems.length > 0 && <div className="mt-4 space-y-3"><DocumentLibrary /><DocumentBackup items={allItems} /><InsuranceExport items={allItems} plan={household?.plan ?? "gratuit"} /><TitaneExports plan={household?.plan ?? "gratuit"} /></div>}
      {allItems.length > 0 && (
        <div className="mt-4 rounded-lg border bg-card p-4">
          <p className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground"><ShieldCheck className="size-4 text-primary" aria-hidden /> Valeur d’achat des biens sous garantie active</p>
          {value.priced > 0 ? (
            <>
              <p className="mt-1 text-3xl tabular-nums">{formatPrice(value.total)}</p>
              <p className="text-xs text-muted-foreground">{value.priced} objet(s) sous garantie active{value.unpriced > 0 ? ` · ${value.unpriced} sans prix renseigné` : ""}</p>
              <p className="mt-2 text-xs text-muted-foreground">Retrouvez vos justificatifs pour faciliter vos démarches. Cette somme est un prix d’achat renseigné, pas une estimation d’indemnisation.</p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">{value.active === 0 ? "Aucun objet n’a de garantie active pour le moment." : "Aucun prix renseigné sur vos objets sous garantie : ajoutez-le depuis la fiche de l’objet pour voir la valeur protégée."}</p>
          )}
        </div>
      )}
      <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-banner px-3 py-2.5 text-banner-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium leading-snug">Un imprévu peut arriver. Vos preuves restent à portée de main.</p>
          <p className="mt-0.5 text-xs leading-relaxed opacity-80">Conservez vos factures et justificatifs pour faciliter vos démarches en cas de sinistre.</p>
        </div>
      </div>
      {allItems.length > 0 && (
        <div className="relative mt-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Rechercher un objet" placeholder="Nom, marque, magasin, référence…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
      )}
      {allItems.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {QUICK_FILTERS.map((q) => (
            <Button key={q.key} size="sm" variant={quick === q.key ? "default" : "outline"} className="rounded-full" aria-pressed={quick === q.key} onClick={() => setQuick(q.key)}>{q.label}</Button>
          ))}
          <Button size="sm" variant={sortDeadline ? "default" : "outline"} className="rounded-full" aria-pressed={sortDeadline} onClick={() => setSortDeadline((v) => !v)}>Trier par échéance</Button>
        </div>
      )}
      {usedCats.length > 0 && (cat === null ? (query.trim() || quick !== "tous" ? null : (
        <div className="mt-6">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Choisir une catégorie</p>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {usedCats.map((c) => (
              <button key={c} type="button" onClick={() => setCat(c)} className="group overflow-hidden rounded-lg border text-left transition-colors hover:border-primary">
                <img src={categoryImage(c) ?? ""} alt="" loading="lazy" width={120} height={64} className="h-14 w-full object-cover" />
                <span className="block truncate px-2 pt-1 text-xs font-medium">{c}</span>
                <span className="block px-2 pb-1.5 text-[11px] text-muted-foreground">{allItems.filter((i) => i.category === c).length} objet(s)</span>
              </button>
            ))}
          </div>
        </div>
      )) : (
        <div className="mt-6 flex items-center gap-2">
          <Button size="sm" variant="outline" className="rounded-full" onClick={() => setCat(null)}>← Toutes les catégories</Button>
          <span className="flex items-center gap-1.5 text-sm font-medium"><img src={categoryImage(cat) ?? ""} alt="" width={18} height={18} className="h-[18px] w-[18px] rounded-full object-cover" />{cat} · {items.length}</span>
        </div>
      ))}

      {(upcoming.length > 0 || firstYearItems.length > 0) && (
        <div className="mt-8 rounded-lg border border-accent/40 bg-accent/10 p-4">
          <p className="flex items-center gap-2 text-sm font-medium"><Bell className="h-4 w-4 text-accent" />Rappels de garantie</p>
          <ul className="mt-2 space-y-1 text-sm">
            {[...new Set([...firstYearItems.map((i) => i.id), ...upcoming.map((u) => u.item.id)])].map((id) => {
              const it = items.find((i) => i.id === id)!;
              const parts = [
                ...(firstYearItems.some((i) => i.id === id) ? ["Fin de la première année aujourd’hui"] : []),
                ...[...new Map(upcoming.filter((u) => u.item.id === id).map((u) => [u.label, u])).values()].map((u) => `${u.label} — fin le ${fmt(u.end)} (${daysLeft(u.end, today)} j)`),
              ];
              return <li key={id}><Link to="/objet/$id" params={{ id }} className="hover:underline"><span className="font-medium">{it.name}</span> · {parts.join(" ; ")}</Link></li>;
            })}
          </ul>
        </div>
      )}

      <RightBanner offset={0} className="mt-8" />
      {items.length === 0 ? (
        allItems.length > 0 ? (
          <div className="mt-12 text-center text-muted-foreground">
            <p>Aucun objet ne correspond{query.trim() ? <> à « {query.trim()} »</> : null}{cat ? <> dans {cat}</> : null}{quick !== "tous" ? <> avec le filtre « {QUICK_FILTERS.find((q) => q.key === quick)?.label} »</> : null}.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => { setQuery(""); setCat(null); setQuick("tous"); }}>Effacer les filtres</Button>
          </div>
        ) : <p className="mt-16 text-center text-muted-foreground">Aucun objet pour l'instant. Ajoutez votre premier achat.</p>
      ) : (
        <>
          <ul className="mt-5 space-y-2">{activeItems.map(renderItem)}</ul>
          {query.trim() && archivedItems.length > 0 && <section className="mt-6"><h2 className="text-xl">Garanties expirées — documents conservés</h2><ul className="mt-3 space-y-2">{archivedItems.map(renderItem)}</ul></section>}
          {activeItems.length === 0 && !query.trim() && <p className="mt-8 text-center text-sm text-muted-foreground">Les garanties de ces objets sont expirées. Leurs documents restent accessibles.</p>}
          {archivedItems.length > 0 && (
            <div className="mt-10 text-center"><Button asChild variant="outline"><Link to="/affaires-classees">Affaires classées ({archivedItems.length})</Link></Button> <Button asChild variant="outline"><Link to="/carnet" search={{}}>Carnet d’entretien</Link></Button></div>
          )}
        </>
      )}
    </main>
  );
}
