import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { BookOpen, Wrench, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { itemsQuery, todayISO, fmt, formatPrice } from "@/lib/items";
import { MAINTENANCE_KINDS, FREQUENCIES, suggestionsFor, entryStatus, addMonths, parseCustomMonths, totals, type MaintenanceKind } from "@/lib/maintenance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export const maintenanceQuery = queryOptions({
  queryKey: ["maintenance"],
  queryFn: async () => {
    const { data, error } = await supabase.from("maintenance_entries").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const Route = createFileRoute("/_authenticated/carnet")({
  validateSearch: (s: Record<string, unknown>): { objet?: string } => (typeof s["objet"] === "string" ? { objet: s["objet"] } : {}),
  head: () => ({ meta: [{ title: "Carnet d’entretien — Mes garanties" }, { name: "description", content: "Historique des entretiens et réparations de vos objets." }, { property: "og:title", content: "Carnet d’entretien — Mes garanties" }, { property: "og:description", content: "Prenez soin de vos objets et conservez leur historique." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(itemsQuery), context.queryClient.ensureQueryData(maintenanceQuery)]),
  component: CarnetPage,
});

const STATUS = { retard: ["En retard", "bg-destructive"], bientot: ["Bientôt", "bg-warranty-extension"], programme: ["Programmé", "bg-warranty-brand"], fait: ["Effectué", "bg-warranty-repair"] } as const;

function CarnetPage() {
  const { objet } = Route.useSearch();
  const { data: items } = useSuspenseQuery(itemsQuery);
  const { data: entries } = useSuspenseQuery(maintenanceQuery);
  const qc = useQueryClient();
  const [open, setOpen] = useState(!!objet);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const today = todayISO();
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? "Objet";
  const scoped = objet ? entries.filter((e) => e.item_id === objet) : entries;
  const upcoming = scoped.filter((e) => e.next_date && e.next_date >= today).sort((a, b) => a.next_date!.localeCompare(b.next_date!));
  const late = scoped.filter((e) => entryStatus(e, today) === "retard");
  const history = scoped.filter((e) => e.done_date).sort((a, b) => b.done_date!.localeCompare(a.done_date!));
  const t = totals(scoped);

  type Intervention = (typeof entries)[number];

  async function change(action: () => Promise<boolean>, success: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await action()) toast.success(success);
      else toast.error("Cette intervention a changé. Vérifiez le carnet avant de réessayer.");
    } catch {
      toast.error("Modification non confirmée. Vérifiez le carnet avant de réessayer.");
    } finally {
      try { await qc.invalidateQueries({ queryKey: ["maintenance"] }); }
      finally { pending.current = false; setBusy(false); }
    }
  }

  function markDone(e: Intervention) {
    const next = e.next_date;
    if (pending.current || !next) return;
    const done = todayISO();
    const repeat = !!e.frequency_months &&
      window.confirm(`Programmer le prochain entretien le ${fmt(addMonths(done, e.frequency_months))} ?`);
    void change(async () => {
      // The server consumes this exact reminder only once, without changing
      // any previous intervention. Do not retry using the legacy UPDATE.
      const { data, error } = await supabase.rpc("complete_maintenance_entry", {
        _id: e.id, _expected_next: next, _expected_done: e.done_date, _done: done, _repeat: repeat,
      });
      if (error) throw error;
      return data === true;
    }, repeat ? "Intervention enregistrée et prochain entretien programmé." : "Intervention enregistrée.");
  }

  function removeEntry(e: Intervention) {
    if (pending.current) return;
    const cancelOnly = !!e.done_date && !!e.next_date;
    if (!window.confirm(cancelOnly
      ? "Annuler ce rappel et garder l’intervention dans l’historique ?"
      : `Supprimer « ${e.title} » du carnet ?`)) return;
    void change(async () => {
      // A stale client must never delete a reminder that was just completed.
      const table = supabase.from("maintenance_entries");
      let q = (cancelOnly ? table.update({ next_date: null }) : table.delete()).eq("id", e.id);
      q = e.done_date ? q.eq("done_date", e.done_date) : q.is("done_date", null);
      q = e.next_date ? q.eq("next_date", e.next_date) : q.is("next_date", null);
      const { data, error } = await q.select("id").maybeSingle();
      if (error) throw error;
      return data?.id === e.id;
    }, cancelOnly ? "Rappel annulé. Historique conservé." : "Intervention supprimée.");
  }

  const Row = ({ e, past }: { e: Intervention; past: boolean }) => {
    const [label, color] = STATUS[past ? "fait" : entryStatus(e, today)];
    const linked = !!e.next_date && !!e.done_date;
    return (
      <li className="min-w-0 rounded-lg border bg-card p-3 text-sm [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 font-medium">{e.title}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={`h-2 w-2 rounded-full ${color}`} />{label}</span>
        </div>
        <Link to="/objet/$id" params={{ id: e.item_id }} className="text-xs text-accent hover:underline">{name(e.item_id)}</Link>
        <p className="text-xs text-muted-foreground">
          {MAINTENANCE_KINDS[e.kind as MaintenanceKind] ?? e.kind}
          {past && e.done_date && ` · fait le ${fmt(e.done_date)}`}
          {!past && e.next_date && ` · prévu le ${fmt(e.next_date)}`}
          {(past || !linked) && e.amount != null && ` · ${formatPrice(Number(e.amount))}`}{e.provider && ` · ${e.provider}`}
        </p>
        {(past || !linked) && <div className="space-y-1 whitespace-pre-line text-xs">
          {e.description && <p>{e.description}</p>}
          {e.parts && <p>Pièces remplacées · {e.parts}</p>}
          {e.notes && <p>{e.notes}</p>}
        </div>}
        {!(past && linked) && <div className="mt-2 flex flex-wrap gap-2">
          {!past && e.next_date && <Button disabled={busy} size="sm" className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" onClick={() => markDone(e)}>Marquer comme effectué</Button>}
          <Button disabled={busy} size="sm" variant="ghost" className="h-auto min-h-11 max-w-full whitespace-normal text-muted-foreground hover:text-destructive" onClick={() => removeEntry(e)}>
            {linked ? "Annuler le rappel" : <><Trash2 className="h-3.5 w-3.5" />Supprimer</>}
          </Button>
        </div>}
      </li>
    );
  };
  const Section = ({ title, list, empty, past = false }: { title: string; list: typeof entries; empty: string; past?: boolean }) => (
    <section className="mt-8"><h2 className="text-xl">{title}</h2>{list.length ? <ul className="mt-3 space-y-2">{list.map((e) => <Row key={e.id} e={e} past={past} />)}</ul> : <p className="mt-2 text-sm text-muted-foreground">{empty}</p>}</section>
  );

  return (
    <main className="mx-auto max-w-3xl px-5 py-12 [overflow-wrap:anywhere]">
      <Button asChild variant="outline" size="sm" className="rounded-full"><Link to="/app">← Objets</Link></Button>
      <h1 className="mt-6 flex items-center gap-3 text-4xl sm:text-5xl"><span className="relative shrink-0 pr-1"><BookOpen className="h-9 w-9 text-accent" /><Wrench className="absolute -bottom-1 right-0 h-4 w-4 text-accent" /></span>Carnet d’entretien</h1>
      <p className="mt-2 text-muted-foreground">Prenez soin de vos objets, prolongez leur durée de vie et conservez leur historique.</p>
      {objet && <p className="mt-2 text-sm">Objet : <strong>{name(objet)}</strong> · <Link to="/carnet" search={{}} className="text-accent hover:underline">Voir tous les objets</Link></p>}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Entretien", t.maintenance], ["Réparations", t.repair], ["Total payé", t.paid], ["Pris en charge", t.covered]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-lg font-medium">{formatPrice(v as number)}</p></div>
        ))}
      </div>
      <Button className="mt-6 h-auto min-h-11 max-w-full whitespace-normal" onClick={() => setOpen((o) => !o)}><Plus />Ajouter une intervention</Button>
      {open && <AddForm items={items} defaultItem={objet} onDone={() => { setOpen(false); qc.invalidateQueries({ queryKey: ["maintenance"] }); }} />}
      <Section title="En retard" list={late} empty="Aucun entretien en retard." />
      <Section title="Prochains entretiens" list={upcoming} empty="Aucun entretien programmé." />
      <Section past title="Historique des interventions" list={history} empty="Aucune intervention enregistrée." />
    </main>
  );
}

function AddForm({ items, defaultItem, onDone }: { items: { id: string; name: string; category: string }[]; defaultItem?: string | undefined; onDone: () => void }) {
  const [f, setF] = useState({ item_id: defaultItem ?? items[0]?.id ?? "", kind: "courant", title: "", done_date: todayISO(), next_date: "", freq: "", customFreq: "", description: "", provider: "", pro: true, amount: "", covered: "", parts: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const inserting = useRef(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const item = items.find((i) => i.id === f.item_id);
  const num = (s: string) => (s.trim() ? Number(s.replace(",", ".")) : null);
  const submit = async (): Promise<void> => {
    if (!f.item_id || !f.title.trim()) { toast.error("Choisissez un objet et indiquez l’intervention."); return; }
    if (f.freq === "custom" && !parseCustomMonths(f.customFreq)) { toast.error("Indiquez un nombre de mois entre 1 et 120."); return; }
    const amount = num(f.amount), covered = num(f.covered);
    if ([amount, covered].some((v) => v !== null && (!Number.isFinite(v) || v < 0)) || (amount !== null && covered !== null && covered > amount)) {
      toast.error("Vérifiez les montants : ils doivent être positifs et la prise en charge ne peut dépasser le coût total.");
      return;
    }
    const freq = f.freq === "custom" ? parseCustomMonths(f.customFreq) : f.freq ? Number(f.freq) : null;
    const next = f.next_date || (freq && f.done_date ? addMonths(f.done_date, freq) : null);
    if (!f.done_date && !next) { toast.error("Indiquez une date d’intervention ou de prochain entretien."); return; }
    if (inserting.current) return;
    inserting.current = true;
    setSaving(true);
    try {
      const { error } = await supabase.from("maintenance_entries").insert({
        item_id: f.item_id, kind: f.kind, title: f.title.trim(), done_date: f.done_date || null, next_date: next, frequency_months: freq,
        description: f.description || null, provider: f.provider || null, by_professional: f.pro, amount, covered_amount: covered, parts: f.parts || null, notes: f.notes || null,
      });
      if (error) throw error;
      toast.success("Intervention enregistrée"); onDone();
    } catch {
      toast.error("Enregistrement non confirmé. Vérifiez le carnet avant de réessayer.");
    } finally {
      inserting.current = false;
      setSaving(false);
    }
  };
  const sel = "h-10 w-full rounded-md border bg-background px-3 text-sm";
  return (
    <div className="mt-4 space-y-3 rounded-lg border bg-card p-4">
      <div><Label>Objet *</Label><select className={sel} value={f.item_id} onChange={(e) => set("item_id", e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>
      <div><Label>Type *</Label><select className={sel} value={f.kind} onChange={(e) => set("kind", e.target.value)}>{Object.entries(MAINTENANCE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><Label>Intervention *</Label><Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Ex. Détartrage" />
        {item && <div className="mt-2 flex flex-wrap gap-1.5">{suggestionsFor(item.category).map((s) => <button key={s} type="button" onClick={() => set("title", s)} className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted">{s}</button>)}</div>}
        <p className="mt-1 text-xs text-muted-foreground">Suggestions indicatives : la fréquence dépend du fabricant, du modèle ou de la réglementation. Consultez la notice.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Date de l’intervention</Label><Input type="date" value={f.done_date} onChange={(e) => set("done_date", e.target.value)} /></div>
        <div><Label>Prochain entretien</Label><Input type="date" value={f.next_date} onChange={(e) => set("next_date", e.target.value)} /></div>
        <div><Label>Répéter</Label><select className={sel} value={f.freq} onChange={(e) => set("freq", e.target.value)}><option value="">Pas de répétition</option>{FREQUENCIES.map((q) => <option key={q.v} value={q.v}>{q.l}</option>)}<option value="custom">Personnalisée (en mois)</option></select></div>
        {f.freq === "custom" && <div><Label>Tous les combien de mois ?</Label><Input inputMode="numeric" placeholder="Ex. 4" value={f.customFreq} onChange={(e) => set("customFreq", e.target.value)} /></div>}
        <div><Label>Réalisé par</Label><select className={sel} value={f.pro ? "1" : "0"} onChange={(e) => set("pro", e.target.value === "1")}><option value="1">Un professionnel</option><option value="0">Moi-même</option></select></div>
        <div><Label>Professionnel / réparateur</Label><Input value={f.provider} onChange={(e) => set("provider", e.target.value)} /></div>
        <div><Label>Montant payé (€)</Label><Input inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} /></div>
        <div><Label>Pris en charge par une garantie (€)</Label><Input inputMode="decimal" value={f.covered} onChange={(e) => set("covered", e.target.value)} /></div>
        <div><Label>Pièces remplacées</Label><Input value={f.parts} onChange={(e) => set("parts", e.target.value)} /></div>
      </div>
      <div><Label>Description</Label><Textarea value={f.description} onChange={(e) => set("description", e.target.value)} /></div>
      <div><Label>Commentaires personnels</Label><Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} /></div>
      <Button onClick={submit} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</Button>
    </div>
  );
}
