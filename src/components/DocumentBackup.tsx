import { useEffect, useRef, useState } from "react";
import { Archive, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { BACKUP_LIMITS, BackupError, type BackupProgress } from "@/lib/document-backup";
import { prepareDocumentBackup, validateBackupAccess } from "@/lib/document-backup-access";
import { saveOrShareBlob } from "@/lib/authenticated-download";
import type { Item } from "@/lib/items";

type DisplayItem = Pick<Item, "id" | "name" | "category" | "household_id" | "user_id">;
type Prepared = Awaited<ReturnType<typeof prepareDocumentBackup>>;

function explain(error: unknown): string {
  switch (error instanceof BackupError ? error.code : "") {
    case "access": return "Votre session ou les droits d'accès ont changé. Reconnectez-vous et recommencez.";
    case "selection": return "Sélectionnez entre 1 et 100 objets.";
    case "limit": return "Cette sélection dépasse 250 fichiers ou 32 Mio de documents. Choisissez moins d'objets, ou téléchargez les gros fichiers individuellement.";
    case "size": return "La taille d'un fichier n'a pas pu être vérifiée. Aucune archive n'a été créée : téléchargez-le individuellement ou réessayez.";
    case "listing": return "La liste des documents n'a pas pu être vérifiée. Aucun ZIP incomplet ne vous sera proposé.";
    case "changed": return "Un document a changé pendant la préparation. Recommencez pour obtenir une nouvelle copie.";
    case "download": return "Un document est inaccessible. La sauvegarde a été interrompue sans supprimer vos fichiers.";
    case "cancelled": return "Préparation annulée.";
    default: return "L'opération n'a pas abouti. Réessayez ou choisissez moins d'objets.";
  }
}

function BackupPanel({ items }: { items: DisplayItem[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Prepared | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [message, setMessage] = useState("");
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    let owner: string | null | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null;
      if (event === "SIGNED_OUT" || (owner !== undefined && owner !== next)) {
        operation.current?.abort();
        operation.current = null;
        setReady(null);
        setSelected([]);
        setBusy(false);
        setProgress(null);
        setMessage("La session a changé. Recommencez après connexion.");
      }
      owner = next;
    });
    return () => { subscription.unsubscribe(); operation.current?.abort(); operation.current = null; };
  }, []);

  function change(ids: string[]) {
    setSelected(ids);
    setReady(null);
    setMessage("");
    setProgress(null);
  }
  function toggle(id: string) {
    if (selected.includes(id)) change(selected.filter((value) => value !== id));
    else if (selected.length < BACKUP_LIMITS.items) change([...selected, id]);
  }
  async function prepare() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setReady(null); setMessage(""); setProgress(null);
    try {
      const result = await prepareDocumentBackup(selected, {
        signal: controller.signal,
        expected: items.filter(item => selected.includes(item.id)).map(({id,user_id,household_id}) => ({id,user_id,household_id})),
        onProgress: (value) => { if (!controller.signal.aborted) setProgress(value); },
      });
      if (!controller.signal.aborted) setReady(result);
    } catch (error) { if (!controller.signal.aborted) setMessage(explain(error)); }
    finally {
      if (operation.current === controller) { operation.current = null; setBusy(false); setProgress(null); }
    }
  }
  async function save() {
    if (!ready || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setMessage("");
    try {
      await validateBackupAccess(ready.userId, ready.ids, controller.signal, ready.scopes);
      if (controller.signal.aborted) return;
      await saveOrShareBlob(ready.blob, ready.filename, { title: "Ma sauvegarde Mes Garanties" });
      if (!controller.signal.aborted) setMessage("Vérifiez que le ZIP a bien été enregistré à l'emplacement choisi.");
    } catch (error) {
      if (!controller.signal.aborted) { setReady(null); setMessage(explain(error)); }
    } finally { if (operation.current === controller) { operation.current = null; setBusy(false); } }
  }

  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Copie locale gratuite : inventaire, fiches, factures et photos accessibles des objets choisis. Aucun changement de vos données. Le ZIP n'est pas chiffré et peut contenir des documents partagés du foyer. Gardez-le en lieu sûr.</p>
    <p className="text-xs text-muted-foreground">100 objets, 250 fichiers et 32 Mio de documents maximum par archive. Vous pouvez faire plusieurs copies par lots. Les documents déjà inaccessibles ne sont pas inclus.</p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => change(items.slice(0, BACKUP_LIMITS.items).map((item) => item.id))}>{items.length > BACKUP_LIMITS.items ? "Choisir les 100 premiers" : "Tout sélectionner"}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => change([])}>Tout désélectionner</Button>
    </div>
    <div className="max-h-56 overflow-y-auto rounded-lg border p-2" role="group" aria-label="Objets à sauvegarder">
      {items.map((item) => <label key={item.id} className="flex min-h-11 items-center gap-3 border-b p-2 last:border-0">
        <input type="checkbox" className="h-4 w-4 shrink-0" checked={selected.includes(item.id)} disabled={busy || (!selected.includes(item.id) && selected.length >= BACKUP_LIMITS.items)} onChange={() => toggle(item.id)} />
        <span className="min-w-0 text-sm"><span className="block break-words font-medium">{item.name}</span><span className="text-xs text-muted-foreground">{item.category}{item.household_id ? " · Foyer" : ""}</span></span>
      </label>)}
    </div>
    <p className="text-sm">{selected.length} objet(s) sélectionné(s)</p>
    {progress && <p role="status" className="text-sm">{progress.phase === "listing" ? "Vérification des objets" : progress.phase === "downloading" ? "Copie des documents" : "Création du ZIP"} · {progress.done}/{progress.total}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {ready ? <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-medium">Archive prête : {ready.fileCount} fichier(s), {(ready.blob.size / 1024 / 1024).toFixed(2)} Mio</p>
      <Button className="w-full" disabled={busy} onClick={() => void save()}><Download /> Enregistrer ou partager le ZIP</Button>
    </div> : <Button className="w-full" disabled={busy || selected.length === 0} onClick={() => void prepare()}>{busy ? "Préparation…" : "Préparer ma sauvegarde ZIP"}</Button>}
    <p className="text-xs text-muted-foreground">Une copie de secours n'est pas une restauration automatique. Aucune suppression n'est effectuée.</p>
  </div>;
}

export function DocumentBackup({ items }: { items: DisplayItem[] }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="outline" className="w-full whitespace-normal text-left"><Archive /> Sauvegarder mes documents (ZIP gratuit)</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Ma copie de secours</DialogTitle><DialogDescription>Choisissez les objets à exporter.</DialogDescription></DialogHeader>
      {open && <BackupPanel items={items} />}
    </DialogContent>
  </Dialog>;
}
