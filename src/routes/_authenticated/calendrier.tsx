import { RightBanner } from "@/components/RightBanner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ArrowUpRight, Bell } from "lucide-react";
import { itemsQuery, todayISO, fmt } from "@/lib/items";
import { maintenanceQuery } from "@/routes/_authenticated/carnet";
import { entryStatus } from "@/lib/maintenance";
import { ALERT_LEAD_LABELS, alertDate, firstYearReminder, itemWarranties, toISO, type AlertKey } from "@/lib/warranty";
import { Button } from "@/components/ui/button";
import { ReminderMarker, WarrantyMarker, WARRANTY_LEGEND } from "@/components/WarrantyMarker";
import { groupByItem, type Deadline, type ItemDeadlines } from "@/lib/deadlines";

export const Route = createFileRoute("/_authenticated/calendrier")({
  head: () => ({ meta: [{ title: "Calendrier des garanties — Mes garanties" }, { name: "description", content: "Retrouvez les fins de garantie et les alertes des objets de votre foyer." }, { property: "og:title", content: "Calendrier des garanties — Mes garanties" }, { property: "og:description", content: "Retrouvez les fins de garantie et les alertes des objets de votre foyer." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(itemsQuery), context.queryClient.ensureQueryData(maintenanceQuery)]),
  component: CalendarPage,
});

type Ev = { id: string; name: string; warranty: string; warrantyKey: string; kind: "end" | "first-year" | AlertKey };
type MaintEv = { id: string; itemId: string; itemName: string; title: string; date: string; status: "retard" | "bientot" | "programme" | "fait" };
const MAINT_DOT = { retard: "bg-destructive", bientot: "bg-warranty-extension", programme: "bg-warranty-brand", fait: "bg-warranty-repair" } as const;
const MAINT_LABEL = { retard: "Entretien en retard", bientot: "Entretien bientôt", programme: "Entretien prévu", fait: "Entretien effectué" } as const;

const kindLabel = (k: Ev["kind"]) => k === "end" ? "Fin de garantie" : k === "first-year" ? "Fin de la première année" : `Alerte ${ALERT_LEAD_LABELS[k]}`;
const short = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

function ItemLine({ g, showDates }: { g: ItemDeadlines; showDates: boolean }) {
  const keys = [...new Set(g.entries.map((e) => e.warrantyKey))];
  const hasReminder = g.entries.some((e) => e.kind !== "end");
  return (
    <Link to="/objet/$id" params={{ id: g.id }} className="flex items-start gap-3 py-2.5 text-sm hover:text-accent">
      <span className="w-14 shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{short(g.date)}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-medium">{g.name}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">{hasReminder && <ReminderMarker />}{keys.map((k) => <WarrantyMarker key={k} warrantyKey={k} />)}</span>
        </span>
        <span className="block text-xs text-muted-foreground">{g.entries.map((e) => `${e.warranty} · ${e.label}${showDates ? ` (${short(e.date)})` : ""}`).join(" — ")}</span>
      </span>
      <ArrowUpRight className="h-4 w-4 shrink-0" />
    </Link>
  );
}

function CalendarPage() {
  const { data: items } = useSuspenseQuery(itemsQuery);
  const { data: maintenance } = useSuspenseQuery(maintenanceQuery);
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [selected, setSelected] = useState<string | null>(null);
  const [showAlerts, setShowAlerts] = useState(true);
  const [showMaint, setShowMaint] = useState(true);
  const events = new Map<string, Ev[]>();
  const push = (d: string, e: Ev) => events.set(d, [...(events.get(d) ?? []), e]);
  items.forEach((i) => {
    if (showAlerts) push(firstYearReminder(i.purchase_date), { id: i.id, name: i.name, warranty: "Rappel", warrantyKey: "base", kind: "first-year" });
    itemWarranties(i).forEach((w) => {
      const warranty = WARRANTY_LEGEND.find((entry) => entry.key === w.key)?.label ?? w.label;
      push(w.end, { id: i.id, name: i.name, warranty, warrantyKey: w.key, kind: "end" });
      if (showAlerts) (i.alerts as AlertKey[]).forEach((a) => push(alertDate(w.end, a), { id: i.id, name: i.name, warranty, warrantyKey: w.key, kind: a }));
    });
  });

  const first = new Date(Date.UTC(ym.y, ym.m, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
  const cells = Array.from({ length: offset + days }, (_, k) => (k < offset ? null : toISO(new Date(Date.UTC(ym.y, ym.m, k - offset + 1)))));
  const shift = (d: number) => { setSelected(null); setYm(({ y, m }) => ({ y: m + d < 0 ? y - 1 : m + d > 11 ? y + 1 : y, m: (m + d + 12) % 12 })); };
  const today = todayISO();
  const maintMap = new Map<string, MaintEv[]>();
  if (showMaint) {
    const itemNames = new Map(items.map((i) => [i.id, i.name]));
    maintenance.forEach((m) => {
      if (!m.next_date) return;
      const ev: MaintEv = { id: m.id, itemId: m.item_id, itemName: itemNames.get(m.item_id) ?? "Objet", title: m.title, date: m.next_date, status: entryStatus(m, today) };
      maintMap.set(m.next_date, [...(maintMap.get(m.next_date) ?? []), ev]);
    });
  }
  const monthEvents = [...events.entries()].filter(([d]) => d.startsWith(`${ym.y}-${String(ym.m + 1).padStart(2, "0")}`)).sort();
  const visibleEvents = selected ? monthEvents.filter(([d]) => d === selected) : monthEvents;
  const visibleGroups = groupByItem(visibleEvents.flatMap(([date, evs]) => evs.map((e): Deadline => ({ ...e, date, label: kindLabel(e.kind) }))));
  const monthPrefix = `${ym.y}-${String(ym.m + 1).padStart(2, "0")}`;
  const visibleMaint = [...maintMap.entries()].filter(([d]) => (selected ? d === selected : d.startsWith(monthPrefix))).sort().flatMap(([, list]) => list);

  return (
    <main className="mx-auto max-w-4xl px-4 py-12 [overflow-wrap:anywhere] sm:px-5">
      <h1 className="text-4xl sm:text-5xl">Calendrier des garanties</h1>
      <RightBanner variant="whisper" offset={7} className="mt-3" />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl capitalize sm:text-3xl">{first.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" aria-label="Mois précédent" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" aria-label="Mois suivant" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs">
        <Button variant="outline" size="sm" onClick={() => { setYm({ y: now.getFullYear(), m: now.getMonth() }); setSelected(null); }}>Aujourd’hui</Button>
        {WARRANTY_LEGEND.map((w) => <span key={w.key} className="flex items-center gap-1.5"><WarrantyMarker warrantyKey={w.key} />{w.label}</span>)}
        <span className="flex items-center gap-1.5"><ReminderMarker />Rappel</span>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={showAlerts} onChange={(e) => setShowAlerts(e.target.checked)} className="accent-accent" /><Bell className="h-3 w-3 text-muted-foreground" />Alertes</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={showMaint} onChange={(e) => setShowMaint(e.target.checked)} className="accent-accent" /><span className="inline-block h-2 w-2 rounded-full bg-warranty-brand" />Entretiens</label>
      </div>
      <div className="mt-8 grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border text-sm">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, k) => (
          <div key={k} className="bg-secondary py-2 text-center text-xs text-muted-foreground">{d}</div>
        ))}
        {cells.map((d, k) => {
          const ev = d ? events.get(d) ?? [] : [];
          const mv = d ? maintMap.get(d) ?? [] : [];
          // WebKit can retain the previous grid row height when icons wrap
          // after rotation. Reserve room only for dates with stacked markers.
          const stacked = ev.length > 3 || (ev.length > 0 && mv.length > 0) || mv.length > 1;
          return (
            d ? <Button key={k} variant="ghost" aria-label={`${fmt(d)}, ${ev.length + mv.length} événement(s)`} aria-pressed={selected === d} onClick={() => setSelected(selected === d ? null : d)} className={`h-auto ${stacked ? "min-h-24" : "min-h-16 sm:min-h-20"} min-w-0 flex-col items-start justify-start gap-1 rounded-none bg-calendar-day p-1 sm:p-1.5 ${selected === d ? `bg-calendar-day ring-2 ring-inset ${d === today ? "ring-destructive" : "ring-primary"}` : d === today ? "ring-2 ring-inset ring-destructive" : ""}`}>
              <span className="flex w-full flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
                <span className="text-xs text-muted-foreground">{Number(d.slice(8))}</span>
                {ev.some((e) => e.kind !== "end") && (
                  <span className="flex flex-wrap items-center gap-0.5">
                    <ReminderMarker />
                    <Bell aria-label="Alertes" className="size-3! text-muted-foreground" />
                  </span>
                )}
              </span>
              <span className="grid w-full grid-cols-2 gap-0.5 empty:hidden [&>span]:w-full [&>span:last-child:nth-child(odd)]:col-span-2">
                {WARRANTY_LEGEND.map((w) => {
                  const ends = ev.filter((e) => e.warrantyKey === w.key && e.kind === "end");
                  return ends.length > 0 ? <WarrantyMarker key={w.key} warrantyKey={w.key} title={ends.map((e) => `${e.name} · ${e.warranty}`).join("\n")} /> : null;
                })}
              </span>
              {mv.length > 0 && (
                <span className="flex w-full flex-wrap items-center gap-0.5" title={mv.map((m) => `${m.itemName} · ${m.title}`).join("\n")}>
                  {mv.slice(0, 3).map((m) => <span key={m.id} className={`inline-block h-2 w-2 rounded-full ${MAINT_DOT[m.status]}`} />)}
                </span>
              )}
            </Button> : <div key={k} className="bg-calendar-day" />
          );
        })}
      </div>
      <div className="mt-8 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl">{selected ? fmt(selected) : "Échéances du mois"}</h2>{selected && <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>Tout le mois</Button>}</div>
        {visibleEvents.length === 0 && visibleMaint.length === 0 && <p className="text-sm text-muted-foreground">{selected ? "Aucune échéance ce jour." : "Aucune échéance ce mois-ci."}</p>}
        {(visibleGroups.length > 0 || visibleMaint.length > 0) && (
          <ul className="divide-y border-y">
            {visibleGroups.map((g) => <li key={g.id}><ItemLine g={g} showDates={!selected} /></li>)}
            {visibleMaint.map((m) => (
              <li key={`m-${m.id}`}>
                <Link to="/carnet" search={{ objet: m.itemId }} className="flex items-start gap-3 py-2.5 text-sm hover:text-accent">
                  <span className="w-14 shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{short(m.date)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><span className="min-w-0 font-medium">{m.itemName} — {m.title}</span><span className={`inline-block h-2 w-2 shrink-0 rounded-full ${MAINT_DOT[m.status]}`} /></span>
                    <span className="block text-xs text-muted-foreground">{MAINT_LABEL[m.status]}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
