import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download, FileText, FolderOpen, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { BackupError } from "@/lib/document-backup";
import { downloadLibraryEntry, loadLibraryPage, validateLibraryFolders } from "@/lib/document-library-access";
import { filterLibrary, mergeLibraryFolders, type LibraryCoverage, type LibraryEntry, type LibraryFileType, type LibraryFolder } from "@/lib/document-library";
import { saveOrShareBlob } from "@/lib/authenticated-download";

const labels = { active: "Garantie renseignée active", expired: "Garanties expirées", unknown: "Échéance inconnue" } as const;

function explain(error: unknown): string {
  if (error instanceof BackupError && error.code === "access") return "La session ou vos autorisations ont changé. Actualisez la bibliothèque après reconnexion.";
  if (error instanceof BackupError && error.code === "changed") return "Le justificatif a changé depuis la lecture. Actualisez la bibliothèque avant de réessayer.";
  if (error instanceof BackupError && error.code === "download") return "Ce fichier ne peut pas être téléchargé actuellement. Aucun document n'a été supprimé.";
  return "La lecture n'a pas abouti. Actualisez la bibliothèque ou ouvrez la fiche de l'objet.";
}

function LibraryPanel() {
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [owner, setOwner] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<LibraryFileType | "all">("all");
  const [coverage, setCoverage] = useState<LibraryCoverage | "all">("all");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const operation = useRef<AbortController | null>(null);
  const currentOwner = useRef<string | null | undefined>(undefined);

  function reset() {
    operation.current?.abort();
    operation.current = null;
    setFolders([]); setOwner(null); setCursor(null); setLoaded(false);
    setLoading(false); setDownloading(null);
  }

  async function load(refresh: boolean) {
    if (operation.current) return;
    if (!refresh && (!cursor || !owner)) return;
    const previous = refresh ? [] : folders;
    // Do not continue displaying an unverified previous page during a read.
    setFolders([]); setLoaded(false);
    if (refresh) { setCursor(null); setOwner(null); }
    const controller = new AbortController();
    operation.current = controller;
    setLoading(true); setMessage("");
    try {
      const page = await loadLibraryPage(refresh ? { signal: controller.signal } : { owner: owner!, cursor: cursor!, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (currentOwner.current !== undefined && currentOwner.current !== page.owner) throw new BackupError("access");
      await validateLibraryFolders(page.owner, mergeLibraryFolders(previous, page.folders), controller.signal);
      if (controller.signal.aborted) return;
      currentOwner.current = page.owner;
      setOwner(page.owner);
      setFolders(mergeLibraryFolders(previous, page.folders));
      setCursor(page.nextCursor); setLoaded(true);
    } catch (error) {
      if (!controller.signal.aborted) {
        setFolders([]); setOwner(null); setCursor(null); setLoaded(false);
        setMessage(explain(error));
      }
    } finally { if (operation.current === controller) { operation.current = null; setLoading(false); } }
  }

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null;
      if (event === "SIGNED_OUT" || (currentOwner.current !== undefined && currentOwner.current !== next)) {
        reset();
        setMessage("La session a changé. Actualisez après connexion.");
      }
      currentOwner.current = next;
    });
    void load(true);
    return () => { subscription.unsubscribe(); operation.current?.abort(); operation.current = null; };
    // Load only on opening the dialog. Refresh and further pages are explicit user actions.
  }, []);

  async function download(entry: LibraryEntry) {
    if (!owner || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setDownloading(entry.item.id + "/" + entry.storageName); setMessage("");
    try {
      await validateLibraryFolders(owner, folders, controller.signal);
      const blob = await downloadLibraryEntry(owner, entry, controller.signal);
      if (controller.signal.aborted) return;
      await saveOrShareBlob(blob, entry.name, { title: "Enregistrer mon justificatif" });
      if (!controller.signal.aborted) setMessage("Vérifiez que le fichier a bien été enregistré à l'emplacement choisi.");
    } catch (error) {
      if (!controller.signal.aborted) {
        setFolders([]); setOwner(null); setCursor(null); setLoaded(false);
        setMessage(explain(error));
      }
    } finally { if (operation.current === controller) { operation.current = null; setDownloading(null); } }
  }

  const entries = folders.flatMap((f) => f.entries);
  const visible = filterLibrary(entries, query, type, coverage);
  const incomplete = folders.filter((f) => !f.complete);
  const busy = loading || downloading !== null;

  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Retrouvez les justificatifs accessibles de vos objets personnels et partagés, y compris ceux dont les garanties sont expirées. Cette bibliothèque ne modifie aucun fichier. Les documents déjà sans fiche reconnue ne sont pas inclus.</p>
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
      <Input type="search" className="pl-9" aria-label="Rechercher un justificatif" placeholder="Fichier, objet, magasin, référence…" value={query} onChange={(e) => setQuery(e.target.value)} />
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="space-y-1 text-xs"><span>Type de document</span><select className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={type} onChange={(e) => setType(e.target.value as LibraryFileType | "all")}><option value="all">Tous les documents</option><option value="pdf">PDF</option><option value="image">Images</option><option value="other">Autres</option></select></label>
      <label className="space-y-1 text-xs"><span>Garanties de l'objet</span><select className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={coverage} onChange={(e) => setCoverage(e.target.value as LibraryCoverage | "all")}><option value="all">Toutes</option><option value="active">Actives</option><option value="expired">Expirées</option><option value="unknown">Non déterminées</option></select></label>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{folders.length} fiche(s) examinée(s) · {entries.length} justificatif(s) accessible(s)</p>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void load(true)}>Actualiser</Button>
    </div>
    {cursor && <p className="text-xs text-muted-foreground">La recherche porte uniquement sur les résultats déjà chargés. Chargez la suite pour examiner les autres objets.</p>}
    {incomplete.length > 0 && <div role="alert" className="rounded-md border p-3 text-sm">
      <p className="font-medium">Certains dossiers n'ont pas pu être vérifiés intégralement ({incomplete.length}).</p>
      <p className="mt-1 text-muted-foreground">Le résultat est partiel. Cela ne signifie pas que vos documents ont disparu.</p>
      {incomplete.map((f) => <p key={f.item.id} className="mt-1"><Link className="underline" to="/objet/$id" params={{ id: f.item.id }}>{f.item.name}</Link></p>)}
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {loading && <p role="status" className="text-sm">Vérification des justificatifs…</p>}
    {loaded && !loading && visible.length === 0 && <p className="text-sm text-muted-foreground">{entries.length ? "Aucun résultat dans les documents chargés avec ces filtres." : "Aucun justificatif accessible trouvé dans les dossiers examinés."}</p>}
    <ul className="max-h-80 overflow-y-auto divide-y rounded-lg border empty:hidden">
      {visible.map((entry) => {
        const key = entry.item.id + "/" + entry.storageName;
        return <li key={key} className="flex items-start gap-3 p-3">
          <FileText className="mt-1 h-5 w-5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="break-all font-medium">{entry.name}</p>
            <Link to="/objet/$id" params={{ id: entry.item.id }} className="block break-words underline">{entry.item.name}</Link>
            <p className="text-xs text-muted-foreground">{entry.item.store ? entry.item.store + " · " : ""}{entry.item.purchaseDate} · {labels[entry.item.coverage]}{entry.item.shared ? " · Foyer" : " · Personnel"}</p>
          </div>
          <Button size="icon" variant="outline" disabled={busy} aria-label={"Télécharger " + entry.name + " — " + entry.item.name} onClick={() => void download(entry)}><Download className="h-4 w-4" /></Button>
        </li>;
      })}
    </ul>
    {cursor && <Button className="w-full" variant="outline" disabled={busy} onClick={() => void load(false)}>Charger les objets suivants</Button>}
    {!cursor && loaded && !incomplete.length && <p className="text-xs text-muted-foreground">Fin des fiches accessibles au moment de la lecture.</p>}
  </div>;
}

export function DocumentLibrary() {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button variant="outline" className="w-full whitespace-normal text-left"><FolderOpen /> Bibliothèque de justificatifs</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Mes justificatifs</DialogTitle><DialogDescription>Recherchez vos preuves d'achat sans ouvrir chaque fiche.</DialogDescription></DialogHeader>
      {open && <LibraryPanel />}
    </DialogContent>
  </Dialog>;
}
