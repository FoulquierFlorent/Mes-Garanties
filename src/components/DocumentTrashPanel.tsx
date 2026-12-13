import { useEffect, useRef, useState } from "react";
import { FileText, Package, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export type TrashEntry = {
  id: string;
  kind: "item" | "document";
  name: string;
  shared: boolean;
  trashedAt: string;
  /** Present for items whose transitions are journaled by the server. */
  revision?: number;
};
export type TrashPage = { entries: TrashEntry[]; complete: boolean };
export type RestoreReceipt =
  | { status: "restored"; id: string; kind: TrashEntry["kind"]; trashedAt: null; revision?: number }
  | { status: "not_available" };
/** A future trusted adapter must recheck the session, scope and expected
 * trash timestamp and, when journaled, the exact revision on the server.
 * Abort alone is not authorization. */
export type TrashGateway = {
  list: (signal: AbortSignal) => Promise<TrashPage>;
  restore: (entry: Pick<TrashEntry, "id" | "kind" | "trashedAt" | "revision">, signal: AbortSignal) => Promise<RestoreReceipt>;
};
const entryKey = (entry: TrashEntry) => entry.kind + ":" + entry.id;
const dateLabel = (value: string) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Date non renseignée" : new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(d);
};

/** Candidate panel, not mounted in the live application. The session key
 * must change on account, household or authorization-scope changes. */
export function DocumentTrashPanel({ sessionKey, gateway }: { sessionKey: string; gateway: TrashGateway }) {
  return <TrashSession key={sessionKey} gateway={gateway} />;
}

function TrashSession({ gateway }: { gateway: TrashGateway }) {
  const [page, setPage] = useState<TrashPage | null>(null);
  const [filter, setFilter] = useState<"all" | TrashEntry["kind"]>("all");
  const [selected, setSelected] = useState<TrashEntry | null>(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const mounted = useRef(false);

  async function load() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setSelected(null); setPage(null); setNotice(""); setError("");
    try {
      const result = await gateway.list(controller.signal);
      if (!controller.signal.aborted && mounted.current) setPage(result);
    } catch {
      if (!controller.signal.aborted && mounted.current) setError("Impossible de vérifier la corbeille. Actualisez après avoir vérifié votre connexion et vos droits.");
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; operation.current?.abort(); operation.current = null; };
  }, [gateway]);

  async function restore() {
    if (!selected || operation.current) return;
    const entry = selected;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setSelected(null); setNotice(""); setError("");
    try {
      const result = await gateway.restore({ id: entry.id, kind: entry.kind, trashedAt: entry.trashedAt, ...(entry.revision === undefined ? {} : { revision: entry.revision }) }, controller.signal);
      if (controller.signal.aborted || !mounted.current) return;
      const confirmed = result.status === "restored" && result.id === entry.id && result.kind === entry.kind && result.trashedAt === null &&
        (entry.revision === undefined || (Number.isSafeInteger(entry.revision) && entry.revision >= 0 && result.revision === entry.revision + 1));
      // Never retain potentially stale records if authorization or state changed.
      setPage(null);
      if (!confirmed) {
        setError("La restauration n'a pas été confirmée. Actualisez la corbeille avant de réessayer.");
        return;
      }
      setNotice(entry.kind === "item" ? "Objet restauré." : "Justificatif restauré.");
      try {
        const fresh = await gateway.list(controller.signal);
        if (!controller.signal.aborted && mounted.current) setPage(fresh);
      } catch {
        if (!controller.signal.aborted && mounted.current) setError("Restauration confirmée, mais la liste n'a pas pu être actualisée.");
      }
    } catch {
      if (!controller.signal.aborted && mounted.current) {
        setPage(null);
        setError("Impossible de confirmer la restauration. Actualisez la corbeille avant toute nouvelle tentative.");
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }

  const entries = page?.entries.filter(e => filter === "all" || e.kind === filter) ?? [];
  return <section className="space-y-4" aria-label="Corbeille">
    <div className="flex items-center gap-2"><Trash2 className="h-5 w-5" aria-hidden="true" /><h2 className="text-lg font-semibold">Corbeille</h2></div>
    <p className="text-sm text-muted-foreground">Retrouvez les objets et justificatifs mis de côté. Restaurer un objet ne supprime pas ses factures. La suppression définitive n'est pas proposée dans cette version.</p>
    <div className="flex flex-wrap gap-2">
      {(["all", "item", "document"] as const).map(kind => <Button key={kind} type="button" variant={filter === kind ? "default" : "outline"} aria-pressed={filter === kind} disabled={busy} onClick={() => { setFilter(kind); setSelected(null); }}>{kind === "all" ? "Tout" : kind === "item" ? "Objets" : "Justificatifs"}</Button>)}
      <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Actualiser</Button>
    </div>
    {busy && <p role="status" className="text-sm">Vérification en cours…</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {page && !page.complete && <p role="alert" className="text-sm">Résultats partiels : certains éléments n'ont pas pu être vérifiés.</p>}
    {page && !busy && entries.length === 0 && <p className="text-sm text-muted-foreground">{page.complete ? (filter === "all" ? "La corbeille est vide." : "Aucun élément de ce type.") : "Aucun élément trouvé dans les résultats chargés."}</p>}
    {page && <ul className="divide-y rounded-lg border empty:hidden">
      {entries.map(entry => <li key={entryKey(entry)} className="flex flex-wrap items-center gap-3 p-3">
        {entry.kind === "item" ? <Package className="h-5 w-5 shrink-0" aria-hidden="true" /> : <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />}
        <div className="min-w-0 flex-1"><p className="break-words font-medium">{entry.name}</p><p className="text-xs text-muted-foreground">{entry.kind === "item" ? "Objet" : "Justificatif"} · {entry.shared ? "Foyer" : "Personnel"} · {dateLabel(entry.trashedAt)}</p></div>
        <Button type="button" variant="outline" disabled={busy} aria-label={"Restaurer " + entry.name} onClick={() => setSelected(entry)}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Restaurer</Button>
      </li>)}
    </ul>}
    {selected && <div role="group" aria-label="Confirmation de restauration" className="space-y-3 rounded-lg border p-3">
      <p className="font-medium">Restaurer « {selected.name} » ?</p>
      <p className="text-sm text-muted-foreground">{selected.kind === "item" ? "L'objet redeviendra accessible selon les droits actuels." : "Le justificatif retrouvera la bibliothèque selon les droits actuels."}</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => setSelected(null)}>Annuler</Button><Button type="button" disabled={busy} onClick={() => void restore()}>Confirmer la restauration</Button></div>
    </div>}
  </section>;
}
