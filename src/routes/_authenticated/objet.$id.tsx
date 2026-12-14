import { ItemWarrantyDetails } from "@/components/ItemWarrantyDetails";
import { itemCoverage, StatusBadge } from "@/components/HouseholdUi";
import { ReceiptSummary } from "@/components/ReceiptSummary";
import { RightBanner } from "@/components/RightBanner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowLeft, Copy, Pencil, Printer, TriangleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { itemsQuery, householdQuery, fmt, todayISO, RETURN_LABELS, formatPrice } from "@/lib/items";
import { itemWarranties, yearsLabel, WARRANTY_LABELS } from "@/lib/warranty";
import { readCommercialTerm, OPTIONAL_WARRANTY_KEYS, isCivilDate } from "@/lib/commercial-warranty";
import { WarrantyYearSelect } from "@/components/WarrantyYearSelect";
import { WarrantyMarker } from "@/components/WarrantyMarker";
import { ItemPhotos, PhotoPicker } from "@/components/ItemPhotos";
import { uploadItemPhotos } from "@/lib/item-photos";
import { buildLetter, type LetterInput, type WarrantyLetterType } from "@/lib/letter";
import { canShowReturnTracking, savedReplacementLetter, returnInputError } from "@/lib/return-flow";
import { saveCheckedItem,itemEditMessage } from "@/lib/checked-item-edit";
import { Receipts } from "@/components/Receipts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Rubrique } from "@/components/Rubrique";
import { CategoryPicker } from "@/components/CategoryPicker";
import { RepairsSection } from "@/components/RepairsSection";
import { currentReturnStep } from "@/lib/deadlines";

export const Route = createFileRoute("/_authenticated/objet/$id")({
  head: () => ({ meta: [{ title: "Objet — Mes garanties" }, { name: "description", content: "Détail, réclamation et suivi de retour." }, { property: "og:title", content: "Objet — Mes garanties" }, { property: "og:description", content: "Factures, lettre de conformité et suivi des retours de votre objet." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(itemsQuery), context.queryClient.ensureQueryData(householdQuery)]),
  component: ItemPage,
});

type InfoKey = "identity" | "description" | "purchase" | "price";
function InfoCard({title,editing,busy,onEdit,children}: {title:string;editing:boolean;busy:boolean;onEdit:()=>void;children:ReactNode}) {
  return <section className="min-w-0 rounded-lg border bg-card p-4">
    <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
      <h2 className="min-w-0 text-lg font-medium [overflow-wrap:anywhere]">{title}</h2>
      <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" disabled={busy} onClick={onEdit} aria-label={(editing?"Annuler : ":"Modifier : ")+title} title={editing?"Annuler":"Modifier"}>{editing?<span aria-hidden="true" className="text-xl">×</span>:<Pencil className="h-4 w-4" aria-hidden="true"/>}</Button>
    </div>
    {children}
  </section>;
}
function InfoValue({label,value}: {label:string;value?:ReactNode}) {
  return <div className="min-w-0 space-y-1"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="min-w-0 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{value||"Non renseigné"}</dd></div>;
}
function ItemPage() {
  const { id } = Route.useParams();
  const { data: items } = useSuspenseQuery(itemsQuery);
  const { data: household } = useSuspenseQuery(householdQuery);
  const qc = useQueryClient();
  const item = items.find((i) => i.id === id);
  const savedLetter = savedReplacementLetter(item?.replacement_letter);
  const [ret, setRet] = useState({
    return_status: item?.return_status ?? "none",
    return_sent_date: item?.return_sent_date ?? "",
    return_tracking: item?.return_tracking ?? "",
    return_notes: item?.return_notes ?? "",
  });
  // Resynchronise le suivi avec la fiche enregistrée (rechargement, autre membre du foyer).
  useEffect(() => {
    if (!item) return;
    setRet({
      return_status: item.return_status ?? "none",
      return_sent_date: item.return_sent_date ?? "",
      return_tracking: item.return_tracking ?? "",
      return_notes: item.return_notes ?? "",
    });
  }, [item?.id, item?.return_status, item?.return_sent_date, item?.return_tracking, item?.return_notes]);
  const [l, setL] = useState({ senderName: savedLetter?.senderName ?? "", senderAddress: savedLetter?.senderAddress ?? "", problem: (savedLetter?.problem ?? "panne") as LetterInput["problem"], details: savedLetter?.details ?? "" });
  const [letterOpen, setLetterOpen] = useState(Boolean(savedLetter));
  const [letterWarranty, setLetterWarranty] = useState<WarrantyLetterType>(savedLetter?.warrantyType ?? "base");
  const [savingLetter, setSavingLetter] = useState(false);
  const [confirmingReturn, setConfirmingReturn] = useState(false);
  const [sentDate, setSentDate] = useState(todayISO());
  const [storeYears, setStoreYears] = useState<number | null>(item?.store_warranty_years ?? null);
  const [brandYears, setBrandYears] = useState<number | null>(item?.brand_warranty_years ?? null);
  const [constructorYears, setConstructorYears] = useState<number | null>(item?.constructor_warranty_years ?? null);
  const [extensionYears, setExtensionYears] = useState<number | null>(item?.extension_warranty_years ?? null);
  const [repairYears, setRepairYears] = useState<number | null>(item?.repair_warranty_years ?? null);
  const [baseYears, setBaseYears] = useState<number | null>(
    item && item.warranty_months > 0 && item.warranty_months % 12 === 0 ? item.warranty_months / 12 : null,
  );
  const [savingWarranties, setSavingWarranties] = useState(false);
  const [savingReturn,setSavingReturn]=useState(false);
  useEffect(() => {
    setStoreYears(item?.store_warranty_years ?? null);
    setBrandYears(item?.brand_warranty_years ?? null);
    setConstructorYears(item?.constructor_warranty_years ?? null);
    setExtensionYears(item?.extension_warranty_years ?? null);
    setRepairYears(item?.repair_warranty_years ?? null);
    setBaseYears(item && item.warranty_months > 0 && item.warranty_months % 12 === 0 ? item.warranty_months / 12 : null);
  }, [item?.id, item?.warranty_months, item?.store_warranty_years, item?.brand_warranty_years, item?.constructor_warranty_years, item?.extension_warranty_years, item?.repair_warranty_years]);
  const [identity, setIdentity] = useState({ name: item?.name ?? "", category: item?.category ?? "Autre", brand: item?.brand ?? "", store: item?.store ?? "" });
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [editingInfo,setEditingInfo]=useState<InfoKey|null>(null);
  useEffect(()=>setEditingInfo(null),[item?.id]);
  useEffect(() => {
    setIdentity({ name: item?.name ?? "", category: item?.category ?? "Autre", brand: item?.brand ?? "", store: item?.store ?? "" });
  }, [item?.id, item?.name, item?.category, item?.brand, item?.store]);
  const [price, setPrice] = useState(item?.price != null ? String(item.price) : "");
  const [savingPrice, setSavingPrice] = useState(false);
  // Resynchronise le prix avec la fiche enregistrée (rechargement, autre membre du foyer).
  useEffect(() => {
    setPrice(item?.price != null ? String(item.price) : "");
  }, [item?.id, item?.price]);
  const [description, setDescription] = useState(item?.description ?? "");
  const [savingDescription, setSavingDescription] = useState(false);
  // Resynchronise le descriptif avec la fiche enregistrée.
  useEffect(() => {
    setDescription(item?.description ?? "");
  }, [item?.id, item?.description]);
  const [orderNumber, setOrderNumber] = useState(item?.order_number ?? "");
  const [purchaseDate, setPurchaseDate] = useState(item?.purchase_date ?? "");
  const [orderDate, setOrderDate] = useState(item?.order_date ?? "");
  const [savingPurchase, setSavingPurchase] = useState(false);
  useEffect(() => {
    setOrderNumber(item?.order_number ?? "");
    setPurchaseDate(item?.purchase_date ?? "");
    setOrderDate(item?.order_date ?? "");
  }, [item?.id, item?.order_number, item?.purchase_date, item?.order_date]);
  const [damagePhotos, setDamagePhotos] = useState<File[]>([]);
  const [uploadingDamage, setUploadingDamage] = useState(false);
  const { data: photoNames = [] } = useQuery({
    queryKey: ["item-photo-names", id],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("item-photos").list(id);
      if (error) return [];
      return (data ?? []).filter((f) => f.id).map((f) => f.name);
    },
  });
  const letterRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);
  const [openSections, setOpenSections] = useState<string[]>(() => (savedLetter ? ["steps"] : []));
  function openSection(key: string) {
    setOpenSections((value) => (value.includes(key) ? value : [...value, key]));
  }
  function setSection(key: string, open: boolean) {
    setOpenSections((value) => (open ? [...new Set([...value, key])] : value.filter((k) => k !== key)));
  }
  function scrollToSection(ref: { current: Element | null }) {
    setTimeout(() => {
      const el = ref.current;
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      }
    }, 300);
  }
  function reportProblem(problem: LetterInput["problem"]) {
    setL((value) => ({ ...value, problem }));
    setLetterOpen(true);
    openSection("steps");
    scrollToSection(letterRef);
  }

  if (!item) return <main className="p-12 text-center">Objet introuvable.</main>;
  const customTermsPresent = OPTIONAL_WARRANTY_KEYS.some(key => {
    const term = readCommercialTerm(item,key);
    return term.state === "invalid" || (term.state === "recorded" && term.source === "custom");
  });
  const baseYearsWhole = item.warranty_months > 0 && item.warranty_months % 12 === 0;
  const originalMonths = item.warranty_months;
  const warrantyRows = itemWarranties(item).map((w) => {
    const custom = w.key === "base" ? null : readCommercialTerm(item,w.key);
    const months = w.key === "base" ? item.warranty_months : custom?.state === "recorded" && custom.term.mode === "months" ? custom.term.months : null;
    return { ...w, duration: months === null ? "Date contractuelle" : months % 12 === 0 ? yearsLabel(months / 12) : months + " mois" };
  });
  const chosenWarranty = warrantyRows.find((w) => w.key === letterWarranty);
  const letter = buildLetter({ ...l, warrantyType: letterWarranty, store: item.store ?? "", itemName: item.name, brand: item.brand, purchaseDate: fmt(item.purchase_date), orderNumber: item.order_number, warrantyEnd: chosenWarranty ? fmt(chosenWarranty.end) : "[Garantie non renseignée]", today: fmt(todayISO()), photoCount: photoNames.length });
  const showReturn = canShowReturnTracking(item.replacement_letter, item.return_sent_date);

  async function saveLetter() {
    if(!item){toast.error("Objet introuvable. Actualisez la fiche.");return;}
    if (!chosenWarranty) { toast.error("Renseignez cette garantie dans la section Garanties avant de rédiger la lettre"); return; }
    if (!l.senderName.trim() || !l.senderAddress.trim()) {
      toast.error("Renseignez votre nom et votre adresse avant d’enregistrer la lettre");
      return;
    }
    setSavingLetter(true);
    try {
      await saveCheckedItem(item,{replacement_letter:{...l,warrantyType:letterWarranty,text:letter}},["purchase_date","warranty_details","warranty_months","repairs"]);
      await qc.invalidateQueries({ queryKey: ["items"] });
      toast.success("Lettre enregistrée");
    } catch { toast.error("Impossible d’enregistrer la lettre"); }
    finally { setSavingLetter(false); }
  }

  async function confirmReturn() {
    if(!item){toast.error("Objet introuvable. Actualisez la fiche.");return;}
    if (!savedLetter || !sentDate || confirmingReturn) return;
    const validation=returnInputError({return_status:"sent",return_sent_date:sentDate},todayISO());
    if(validation){toast.error(validation);return;}
    setConfirmingReturn(true);
    try {
      await saveCheckedItem(item,{return_status:"sent",return_sent_date:sentDate},["replacement_letter"]);
      setRet((value) => ({ ...value, return_status: "sent", return_sent_date: sentDate }));
      await qc.invalidateQueries({ queryKey: ["items"] });
      toast.success("Renvoi confirmé");
    } catch { toast.error("Impossible de confirmer le renvoi"); }
    finally { setConfirmingReturn(false); }
  }

  async function saveReturn() {
    if(!item){toast.error("Objet introuvable. Actualisez la fiche.");return;}
    if(savingReturn)return;
    const patch={...ret,return_sent_date:ret.return_sent_date||null};
    const validation=returnInputError(patch,todayISO());
    if(validation){toast.error(validation);return;}
    setSavingReturn(true);
    try{
      await saveCheckedItem(item,patch,["replacement_letter"]);
      await qc.invalidateQueries({queryKey:["items"]});
      toast.success("Suivi enregistré");
    }catch(error){toast.error(itemEditMessage(error));}
    finally{setSavingReturn(false);}
  }
  async function assignMember(userId: string) {
    const { error } = await supabase.from("items").update({ user_id: userId }).eq("id", id);
    if (error) { toast.error("Attribution impossible avec cette offre ou ce membre"); return; }
    await qc.invalidateQueries({ queryKey: ["items"] });
    toast.success("Objet attribué au membre");
  }
  const infoBusy=savingIdentity||savingPurchase||savingPrice||savingDescription;
  function editInfo(section:InfoKey) {
    if(infoBusy||!item)return;
    setIdentity({name:item.name,category:item.category??"Autre",brand:item.brand??"",store:item.store??""});
    setPrice(item.price!=null?String(item.price):"");
    setDescription(item.description??"");
    setOrderNumber(item.order_number??"");
    setPurchaseDate(item.purchase_date??"");
    setOrderDate(item.order_date??"");
    setEditingInfo(previous=>previous===section?null:section);
  }
  async function saveIdentity() {
    if (!item) return;
    const name = identity.name.trim(), category = identity.category.trim();
    if (!name || !category) { toast.error("Le nom et la catégorie sont obligatoires"); return; }
    if(name!==item.name&&name.length>50){toast.error("Le nom doit contenir au maximum 50 caractères");return;}
    setSavingIdentity(true);
    try {
      const { data, error } = await supabase.from("items").update({ name, category, brand: identity.brand.trim(), store: identity.store.trim() }).eq("id", id).select("id").single();
      if (error || !data) throw error ?? new Error("not_updated");
      await qc.invalidateQueries({ queryKey: ["items"] });
      setEditingInfo(null);
      toast.success("Informations de l’objet enregistrées");
    } catch { toast.error("Impossible de modifier l’objet"); }
    finally { setSavingIdentity(false); }
  }
  async function saveDescription() {
    setSavingDescription(true);
    try {
      const { error } = await supabase.from("items").update({ description: description.trim() || null }).eq("id", id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["items"] });
      setEditingInfo(null);
      toast.success("Descriptif enregistré");
    } catch { toast.error("Impossible d’enregistrer le descriptif"); }
    finally { setSavingDescription(false); }
  }
  async function savePurchase() {
    if(!item){toast.error("Objet introuvable. Actualisez la fiche.");return;}
    if (!isCivilDate(purchaseDate) || (orderDate&&!isCivilDate(orderDate))) { toast.error("Vérifiez la date d’achat et la date de commande."); return; }
    setSavingPurchase(true);
    try {
      await saveCheckedItem(item,{order_number:orderNumber.trim()||null,order_date:orderDate||null,purchase_date:purchaseDate},["warranty_details","warranty_months"]);
      await qc.invalidateQueries({ queryKey: ["items"] });
      setEditingInfo(null);
      toast.success("Informations d’achat enregistrées");
    } catch { toast.error("Impossible d’enregistrer les informations d’achat"); }
    finally { setSavingPurchase(false); }
  }
  async function savePrice() {
    const trimmed = price.trim().replace(",", ".");
    const value = trimmed === "" ? null : Number(trimmed);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      toast.error("Le prix doit être un nombre positif");
      return;
    }
    setSavingPrice(true);
    try {
      const { error } = await supabase.from("items").update({ price: value }).eq("id", id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["items"] });
      setEditingInfo(null);
      toast.success(value === null ? "Prix retiré" : "Prix enregistré");
    } catch { toast.error("Impossible d’enregistrer le prix"); }
    finally { setSavingPrice(false); }
  }
  async function saveWarranties() {
    if(!item){toast.error("Objet introuvable. Actualisez la fiche.");return;}
    if (customTermsPresent) { toast.error("Durées personnalisées : utilisez un formulaire compatible."); return; }
    setSavingWarranties(true);
    try {
      const patch: { store_warranty_years: number | null; brand_warranty_years: number | null; constructor_warranty_years: number | null; extension_warranty_years: number | null; repair_warranty_years: number | null; warranty_months?: number } = {
        store_warranty_years: storeYears,
        brand_warranty_years: brandYears,
        constructor_warranty_years: constructorYears,
        extension_warranty_years: extensionYears,
        repair_warranty_years: repairYears,
      };
      if (baseYearsWhole && baseYears !== null && baseYears * 12 !== originalMonths) patch.warranty_months = baseYears * 12;
      await saveCheckedItem(item,patch,["warranty_details","purchase_date","warranty_months"]);
      await qc.invalidateQueries({ queryKey: ["items"] });
      toast.success("Garanties enregistrées");
    } catch(error) { toast.error(itemEditMessage(error)); }
    finally { setSavingWarranties(false); }
  }
  async function attachDamagePhotos() {
    if (!damagePhotos.length) return;
    setUploadingDamage(true);
    try {
      const failed = await uploadItemPhotos(id, damagePhotos);
      setDamagePhotos(failed);
      await qc.invalidateQueries({ queryKey: ["item-photos", id] });
      await qc.invalidateQueries({ queryKey: ["item-photo-names", id] });
      if (failed.length) toast.error("Certaines photos n'ont pas pu être jointes. Réessayez.");
      else toast.success("Photo jointe au dossier de l'objet");
    } catch { toast.error("Envoi de la photo impossible"); }
    finally { setUploadingDamage(false); }
  }

  function print() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<pre style="font-family:Georgia,serif;font-size:14px;white-space:pre-wrap;max-width:640px;margin:40px auto">${letter.replace(/</g, "&lt;")}</pre>`);
    w.document.close();
    w.print();
  }

  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl px-4 py-8 sm:px-5 sm:py-12">
      <Link to="/app" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Retour</Link>
      <ItemPhotos itemId={item.id} />
      <p className="mt-6 text-xs uppercase tracking-wider text-accent [overflow-wrap:anywhere]">{item.category}</p>
      <h1 className="min-w-0 text-3xl [overflow-wrap:anywhere] sm:text-5xl">{item.name}</h1>
      <div className="mt-4"><InfoCard title="Identité de l’objet" editing={editingInfo==="identity"} busy={infoBusy} onEdit={()=>editInfo("identity")}>
        {editingInfo==="identity"?(<form noValidate={identity.name===item.name&&item.name.length>50} className="min-w-0 space-y-3" onSubmit={(e) => { e.preventDefault(); void saveIdentity(); }}>
          <fieldset disabled={savingIdentity} className="min-w-0 space-y-3">
            <div className="min-w-0 space-y-1"><Label htmlFor="edit-item-name">Nom de l’objet</Label><Input id="edit-item-name" required maxLength={50} value={identity.name} onChange={(e) => setIdentity((v) => ({ ...v, name: e.target.value }))} /></div>
            <div className="space-y-1"><Label>Catégorie</Label><CategoryPicker category={identity.category} onCategory={(category) => setIdentity((v) => ({ ...v, category }))} name={identity.name} onType={() => { /* Keep the exact existing product name. */ }} /></div>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="edit-item-brand">Marque</Label><Input id="edit-item-brand" value={identity.brand} onChange={(e) => setIdentity((v) => ({ ...v, brand: e.target.value }))} /></div>
              <div className="space-y-1"><Label htmlFor="edit-item-store">Enseigne</Label><Input id="edit-item-store" value={identity.store} onChange={(e) => setIdentity((v) => ({ ...v, store: e.target.value }))} /></div>
            </div>
            <div className="flex flex-wrap gap-2"><Button type="submit" disabled={savingIdentity||(identity.name.trim()!==item.name&&identity.name.trim().length>50)}>{savingIdentity ? "Enregistrement…" : "Enregistrer"}</Button><Button type="button" variant="outline" onClick={()=>editInfo("identity")}>Annuler</Button></div>
              </fieldset>
        </form>):<dl className="grid min-w-0 grid-cols-2 gap-3"><InfoValue label="Catégorie" value={item.category}/><InfoValue label="Marque" value={item.brand}/><InfoValue label="Enseigne" value={item.store}/></dl>}
      </InfoCard></div>
      <div className="mt-3">{itemCoverage(item, todayISO()).status ? <StatusBadge value={itemCoverage(item, todayISO()).status ?? "expired"} /> : <span className="text-sm text-muted-foreground">Informations insuffisantes</span>}</div>

      <section className="mt-6 border-y py-6">
        <h2 className="text-2xl">Garanties</h2>
        <ItemWarrantyDetails item={item} />
        <Rubrique compact title="Modifier les durées" open={openSections.includes("durations")} onOpenChange={(o) => setSection("durations", o)}>
        {customTermsPresent && <p className="mt-3 text-sm text-muted-foreground">Cette fiche contient des durées personnalisées ou à vérifier. Les anciens sélecteurs d’années ne peuvent pas les modifier.</p>}
        <fieldset disabled={savingWarranties || customTermsPresent} className="mt-4 grid min-w-0 gap-4 sm:grid-cols-3 [&_button]:min-h-11">
          {baseYearsWhole && <WarrantyYearSelect id="base-years" label="Garantie légale de conformité" value={baseYears} onChange={setBaseYears} optional={false} warrantyKey="base" />}
          <WarrantyYearSelect id="store-years" label="Garantie magasin" value={storeYears} onChange={setStoreYears} warrantyKey="store" />
          <WarrantyYearSelect id="brand-years" label="Garantie de marque" value={brandYears} onChange={setBrandYears} warrantyKey="brand" />
          <WarrantyYearSelect id="constructor-years" label="Garantie constructeur" value={constructorYears} onChange={setConstructorYears} warrantyKey="constructor" />
          <WarrantyYearSelect id="extension-years" label="Garantie d’extension" value={extensionYears} onChange={setExtensionYears} warrantyKey="extension" />
          <WarrantyYearSelect id="repair-years" label="Garantie de réparation" value={repairYears} onChange={setRepairYears} warrantyKey="repair" />
        </fieldset>
        <div className="mt-4 space-y-1.5">
          {warrantyRows.map((w) => <p key={w.key} className="text-sm text-muted-foreground pl-8 -indent-8"><WarrantyMarker warrantyKey={w.key} className="mr-2" />{w.label} · {w.duration} · jusqu’au {fmt(w.end)}</p>)}
        </div>
        <Button className="mt-4 h-auto min-h-11 w-full whitespace-normal sm:w-auto" disabled={savingWarranties || customTermsPresent} onClick={saveWarranties}>{savingWarranties ? "Enregistrement…" : "Enregistrer les garanties"}</Button>
        </Rubrique>
      </section>

      <div className="mt-4 grid min-w-0 gap-3">
        <InfoCard title="Achat" editing={editingInfo==="purchase"} busy={infoBusy} onEdit={()=>editInfo("purchase")}>
          {editingInfo==="purchase"?<form className="min-w-0 space-y-3" onSubmit={e=>{e.preventDefault();void savePurchase();}}>
            <fieldset disabled={savingPurchase} className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1"><Label htmlFor="item-purchase-date">Date d’achat</Label><Input id="item-purchase-date" className="min-w-0 w-full" type="date" required value={purchaseDate} onChange={e=>setPurchaseDate(e.target.value)}/></div>
              <div className="min-w-0 space-y-1"><Label htmlFor="item-order-date">Date de facture ou de commande</Label><Input id="item-order-date" className="min-w-0 w-full" type="date" value={orderDate} onChange={e=>setOrderDate(e.target.value)}/></div>
              <div className="min-w-0 space-y-1 sm:col-span-2"><Label htmlFor="item-order">N° de commande ou de facture</Label><Input id="item-order" value={orderNumber} onChange={e=>setOrderNumber(e.target.value)}/></div>
            </fieldset>
            <div className="flex flex-wrap gap-2"><Button type="submit" disabled={savingPurchase}>{savingPurchase?"Enregistrement…":"Enregistrer"}</Button><Button type="button" variant="outline" disabled={savingPurchase} onClick={()=>editInfo("purchase")}>Annuler</Button></div>
          </form>:<dl className="grid min-w-0 grid-cols-2 gap-3"><InfoValue label="Date d’achat" value={item.purchase_date?fmt(item.purchase_date):undefined}/><InfoValue label="Date de facture ou de commande" value={item.order_date?fmt(item.order_date):undefined}/><div className="col-span-2 min-w-0"><InfoValue label="N° de commande ou de facture" value={item.order_number}/></div></dl>}
        </InfoCard>
        <InfoCard title="Prix d’achat" editing={editingInfo==="price"} busy={infoBusy} onEdit={()=>editInfo("price")}>
          {editingInfo==="price"?<form className="min-w-0 space-y-3" onSubmit={e=>{e.preventDefault();void savePrice();}}><Label htmlFor="item-price">Prix (€)</Label><Input id="item-price" type="number" min="0" step="0.01" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} disabled={savingPrice}/><p className="text-xs text-muted-foreground">Laissez vide pour retirer le prix.</p><div className="flex flex-wrap gap-2"><Button type="submit" disabled={savingPrice}>{savingPrice?"Enregistrement…":"Enregistrer"}</Button><Button type="button" variant="outline" disabled={savingPrice} onClick={()=>editInfo("price")}>Annuler</Button></div></form>:<p className="text-sm">{item.price!=null?formatPrice(item.price):"Non renseigné"}</p>}
        </InfoCard>
        <InfoCard title="Descriptif de l’objet" editing={editingInfo==="description"} busy={infoBusy} onEdit={()=>editInfo("description")}>
          {editingInfo==="description"?<form className="min-w-0 space-y-3" onSubmit={e=>{e.preventDefault();void saveDescription();}}><Label htmlFor="item-description">Modèle, référence, numéro de série…</Label><Textarea id="item-description" value={description} onChange={e=>setDescription(e.target.value)} disabled={savingDescription}/><div className="flex flex-wrap gap-2"><Button type="submit" disabled={savingDescription}>{savingDescription?"Enregistrement…":"Enregistrer"}</Button><Button type="button" variant="outline" disabled={savingDescription} onClick={()=>editInfo("description")}>Annuler</Button></div></form>:<p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.description||"Non renseigné"}</p>}
        </InfoCard>
      </div>
      {household?.plan === "famille" && (
        <section className="mt-6 border-y py-6">
          <h2 className="text-2xl">Attribution</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choisissez le membre du foyer responsable de cet objet.</p>
          <div className="mt-4 max-w-sm space-y-1.5">
            <Label htmlFor="item-member">Objet attribué à</Label>
            <Select value={item.user_id} onValueChange={assignMember}>
              <SelectTrigger id="item-member"><SelectValue /></SelectTrigger>
              <SelectContent>{household.members.map((member) => <SelectItem key={member.user_id} value={member.user_id}>{member.display_name?.trim() || "Membre"}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </section>
      )}

      <Button className="mt-6" variant="outline" onClick={() => { openSection("steps"); scrollToSection(stepsRef); }}><TriangleAlert />Signaler un problème</Button>

      <div className="mt-8">
        <Rubrique title="Factures, tickets et résumé" open={openSections.includes("docs")} onOpenChange={(o) => setSection("docs", o)} contentClassName="pb-6 [&>section:first-child]:mt-0 [&>section:first-child]:border-t-0">
          <Receipts itemId={item.id} />
          <ReceiptSummary itemId={item.id} summary={item.receipt_summary ?? null} />
        </Rubrique>
        <Rubrique title="Réparations et SAV" open={openSections.includes("repairs")} onOpenChange={(o) => setSection("repairs", o)}>
          <RepairsSection item={item} />
          <Button asChild variant="outline" size="sm" className="mt-4"><Link to="/carnet" search={{ objet: item.id }}>Ouvrir le carnet d’entretien</Link></Button>
        </Rubrique>
        <div ref={stepsRef}>
          <Rubrique
            title="Démarches en cas de problème"
            badge={<span className="flex gap-2 font-sans text-xs font-normal">{savedLetter && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Lettre enregistrée</span>}{showReturn && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Retour {RETURN_LABELS[ret.return_status]}</span>}</span>}
            open={openSections.includes("steps")}
            onOpenChange={(o) => setSection("steps", o)}
            contentClassName="space-y-6 pb-6 pt-2"
          >
            {(() => {
              const step = currentReturnStep(Boolean(savedLetter), item.return_sent_date, letterOpen);
              const steps = ["Signaler le problème", "Rédiger et enregistrer la lettre", "Envoyer et suivre le retour"];
              return (
                <ol aria-label="Guide des démarches" className="grid gap-2 sm:grid-cols-3">
                  {steps.map((s, k) => {
                    const n = k + 1;
                    const state = n < step ? "done" : n === step ? "current" : "todo";
                    return (
                      <li key={s} aria-current={state === "current" ? "step" : undefined} className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-sm ${state === "current" ? "border-primary bg-secondary font-medium" : "text-muted-foreground"}`}>
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${state === "todo" ? "border" : "bg-primary text-primary-foreground"}`}>{state === "done" ? "✓" : n}</span>
                        <span className="min-w-0">{s}{n === 3 && state === "current" && <span className="block text-xs font-normal text-muted-foreground">{item.return_sent_date ? `Envoyé le ${fmt(item.return_sent_date)}` : "Indiquez la date d’envoi"}</span>}</span>
                      </li>
                    );
                  })}
                </ol>
              );
            })()}
            <section className="border-y py-5">
              <h2 className="text-2xl">Que se passe-t-il avec cet objet ?</h2>
              <RightBanner variant="whisper" offset={8} className="mt-2" />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => reportProblem("panne")}>Dysfonctionnement</Button>
                <Button variant="outline" onClick={() => reportProblem("casse")}>Objet détérioré ou cassé</Button>
                <Button variant="outline" onClick={() => reportProblem("hs")}>Ne fonctionne plus</Button>
              </div>
              <div className="mt-5">
                <p className="text-sm font-medium">Photo de l’objet endommagé</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Elle est rangée avec les documents de la fiche et signalée dans la lettre.</p>
                <div className="mt-2"><PhotoPicker files={damagePhotos} onChange={setDamagePhotos} disabled={uploadingDamage} /></div>
                {damagePhotos.length > 0 && <Button className="mt-3" disabled={uploadingDamage} onClick={attachDamagePhotos}>{uploadingDamage ? "Envoi…" : "Joindre au dossier"}</Button>}
              </div>
            </section>

            <section ref={letterRef} className="scroll-mt-6 border-t py-6">
              <h2 className="text-2xl">Lettre de demande de remplacement</h2>
              <RightBanner offset={9} className="mt-4" />
              {!letterOpen && <Button className="mt-4" variant="outline" onClick={() => setLetterOpen(true)}>Rédiger une lettre</Button>}
              {letterOpen && <>
              <div className="mt-4 space-y-1.5"><Label htmlFor="letter-warranty">Garantie utilisée</Label>
                <Select value={letterWarranty} onValueChange={(value) => { if (value in WARRANTY_LABELS) setLetterWarranty(value as WarrantyLetterType); }}>
                  <SelectTrigger id="letter-warranty"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["base", "store", "brand", "constructor", "extension", "repair"] as const).map((k) => (
                      <SelectItem key={k} value={k}><WarrantyMarker warrantyKey={k} />{WARRANTY_LABELS[k]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!chosenWarranty && <p className="mt-3 text-sm text-destructive">Cette garantie n’est pas renseignée pour cet objet. Ajoutez sa durée dans la section Garanties.</p>}
              <p className="mt-3 text-sm text-muted-foreground">La garantie légale de conformité concerne les défauts couverts par la loi lors d’un achat auprès d’un vendeur professionnel. Une casse accidentelle ou une mauvaise utilisation n’est pas automatiquement couverte ; la durée de garantie enregistrée ne suffit pas à établir vos droits.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="letter-name">Votre nom</Label><Input id="letter-name" value={l.senderName} onChange={(e) => setL({ ...l, senderName: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Problème</Label>
                  <Select value={l.problem} onValueChange={(v) => setL({ ...l, problem: v as LetterInput["problem"] })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="panne">Dysfonctionnement</SelectItem>
                      <SelectItem value="casse">Objet cassé</SelectItem>
                      <SelectItem value="hs">Ne marche plus</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="letter-address">Votre adresse</Label><Input id="letter-address" value={l.senderAddress} onChange={(e) => setL({ ...l, senderAddress: e.target.value })} /></div>
                <div className="space-y-1.5 sm:col-span-2"><Label>Description du problème (facultatif)</Label><Textarea value={l.details} onChange={(e) => setL({ ...l, details: e.target.value })} /></div>
              </div>
              <pre className="mt-6 whitespace-pre-wrap rounded-md border bg-background p-5 font-serif text-[15px] leading-relaxed">{letter}</pre>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button disabled={savingLetter || !chosenWarranty} onClick={saveLetter}>{savingLetter ? "Enregistrement…" : "Enregistrer la lettre"}</Button>
                <Button disabled={!chosenWarranty} variant="outline" onClick={() => { navigator.clipboard.writeText(letter); toast.success("Lettre copiée"); }}><Copy className="h-4 w-4" />Copier</Button>
                <Button disabled={!chosenWarranty} onClick={print}><Printer className="h-4 w-4" />Imprimer / PDF</Button>
              </div>
              </>}
            </section>
            {savedLetter && !showReturn && <section className="border-t py-6">
              <div className="space-y-1.5"><Label htmlFor="confirm-sent-date">Date du renvoi effectué</Label><Input id="confirm-sent-date" type="date" value={sentDate} onChange={(e) => setSentDate(e.target.value)} /></div>
              <Button className="mt-4" disabled={confirmingReturn || !sentDate} onClick={confirmReturn}>{confirmingReturn ? "Confirmation…" : "Confirmer le renvoi effectué"}</Button>
            </section>}
            {showReturn && <section className="mt-8 rounded-lg border bg-card p-6">
              <h2 className="text-2xl">Suivi du retour</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label>Statut</Label>
                  <Select value={ret.return_status} onValueChange={(v) => setRet({ ...ret, return_status: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(RETURN_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="return-date">Date d'envoi</Label><Input id="return-date" type="date" value={ret.return_sent_date} onChange={(e) => setRet({ ...ret, return_sent_date: e.target.value })} /></div>
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="return-tracking">N° de suivi / dossier</Label><Input id="return-tracking" value={ret.return_tracking} onChange={(e) => setRet({ ...ret, return_tracking: e.target.value })} /></div>
                <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="return-notes">Notes</Label><Textarea id="return-notes" value={ret.return_notes} onChange={(e) => setRet({ ...ret, return_notes: e.target.value })} /></div>
              </div>
              <Button className="mt-4" disabled={savingReturn} onClick={saveReturn}>{savingReturn?"Enregistrement…":"Enregistrer"}</Button>
            </section>}
          </Rubrique>
        </div>
      </div>
    </main>
  );
}
