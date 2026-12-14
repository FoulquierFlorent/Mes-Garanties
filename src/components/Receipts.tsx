import { PrivateFileDialog } from "@/components/PrivateFileDialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, Trash2, Camera, Image as ImageIcon, ScanText, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { uploadReceipt, receiptDisplayName } from "@/lib/receipt-upload";
import { saveOrShareBlob } from "@/lib/authenticated-download";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function Receipts({ itemId }: { itemId: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<{ name: string; text: string } | null>(null);
  const [opened, setOpened] = useState<{ itemId: string; name: string } | null>(null);
  const key = ["receipts", itemId];
  const {
    data: files = [],
    isError,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: async () => {
      // List all pages, including older documents beyond the storage API's default page.
      const all: { name: string }[] = [];
      const pageSize = 100;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.storage
          .from("receipts")
          .list(itemId, { limit: pageSize, offset, sortBy: { column: "name", order: "asc" } });
        if (error || !data) throw error ?? new Error("receipts_unavailable");
        all.push(
          ...data.filter(
            (f) =>
              f.id !== null && f.name !== ".emptyFolderPlaceholder" && !f.name.endsWith(".ocr.txt"),
          ),
        );
        if (data.length < pageSize) return all;
      }
    },
  });

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) {
        try {
          const name = await uploadReceipt(itemId, f);
          if (f.type.startsWith("image/")) await readPhoto(name, f);
        } catch {
          toast.error(`Échec : ${f.name}. Le fichier n’a pas été confirmé comme enregistré.`);
        }
      }
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: key });
      if (input.current) input.current.value = "";
      if (galleryInput.current) galleryInput.current.value = "";
      if (pdfInput.current) pdfInput.current.value = "";
    }
  }

  async function readPhoto(name: string, photo?: Blob) {
    setReading(name);
    setProgress(0);
    let worker: Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>> | undefined;
    try {
      const { data: saved } = await supabase.storage
        .from("receipts")
        .download(`${itemId}/${name}.ocr.txt`, {}, { cache: "no-store" });
      if (saved) {
        setPreview({ name, text: await saved.text() });
        return;
      }
      const blob =
        photo ??
        (
          await supabase.storage
            .from("receipts")
            .download(`${itemId}/${name}`, {}, { cache: "no-store" })
        ).data;
      if (!blob) throw new Error("Photo inaccessible");
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("fra", 1, {
        logger: (m) => {
          if (m.status === "recognizing text") setProgress(Math.round(m.progress * 100));
        },
      });
      const { data } = await worker.recognize(blob);
      const text = data.text.trim();
      if (!text) {
        toast.error("Ticket illisible : essayez une photo plus nette.");
        return;
      }
      const { error } = await supabase.storage
        .from("receipts")
        .upload(
          `${itemId}/${name}.ocr.txt`,
          new Blob([text], { type: "text/plain;charset=utf-8" }),
        );
      if (error) toast.error("Texte lu, mais son classement a échoué.");
      setPreview({ name, text });
    } catch {
      toast.error("Lecture impossible. La photo reste disponible ; vous pouvez réessayer.");
    } finally {
      await worker?.terminate();
      setReading(null);
    }
  }
  async function download(name: string) {
    try {
      const { data, error } = await supabase.storage
        .from("receipts")
        .download(`${itemId}/${name}`, {}, { cache: "no-store" });
      if (error || !data) throw error ?? new Error("receipt_unavailable");
      await saveOrShareBlob(data, receiptDisplayName(name), {
        title: "Enregistrer mon justificatif",
      });
    } catch {
      toast.error("Impossible de télécharger ce justificatif. Réessayez plus tard.");
    }
  }
  async function remove(name: string) {
    const { error } = await supabase.storage
      .from("receipts")
      .remove([`${itemId}/${name}`, `${itemId}/${name}.ocr.txt`]);
    if (error) {
      toast.error("Suppression impossible");
      return;
    }
    if (preview?.name === name) setPreview(null);
    toast.success("Justificatif supprimé");
    qc.invalidateQueries({ queryKey: key });
  }

  return (
    <section className="mt-8 border-t py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl">Mes justificatifs</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={busy || reading !== null}
            onClick={() => input.current?.click()}
          >
            <Camera className="h-4 w-4" />
            {busy ? "Envoi…" : "Photo"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || reading !== null}
            onClick={() => galleryInput.current?.click()}
          >
            <ImageIcon className="h-4 w-4" />
            Galerie
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || reading !== null}
            onClick={() => pdfInput.current?.click()}
          >
            <FileText className="h-4 w-4" />
            PDF
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          hidden
          onChange={(e) => upload(e.target.files)}
          aria-label="Prendre une photo du ticket"
        />
        <input
          ref={galleryInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => upload(e.target.files)}
          aria-label="Choisir dans la galerie"
        />
        <input
          ref={pdfInput}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => upload(e.target.files)}
          aria-label="Ajouter une facture PDF"
        />
      </div>
      {isError ? (
        <div role="alert" className="mt-4 space-y-2 text-sm">
          <p>Impossible de vérifier vos justificatifs. Cela ne signifie pas qu’ils ont disparu.</p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Réessayer
          </Button>
        </div>
      ) : isLoading ? (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Chargement des justificatifs…
        </p>
      ) : files.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Prenez en photo votre ticket, ajoutez une facture PDF ou choisissez une capture d'écran
          dans votre galerie.
        </p>
      ) : (
        <ul className="mt-4 divide-y">
          {files.map((f) => (
            <li key={f.name} className="flex items-center gap-3 py-2 text-sm">
              <FileText className="h-4 w-4 text-accent" />
              <Button
                variant="link"
                className="min-w-0 flex-1 justify-start p-0"
                onClick={() => setOpened({ itemId, name: f.name })}
              >
                <span className="truncate">{receiptDisplayName(f.name)}</span>
              </Button>
              {/\.(jpe?g|png|webp|bmp)$/i.test(f.name) && (
                <Button
                  variant="ghost"
                  size="icon"
                  title="Lire le ticket"
                  aria-label={`Lire le ticket ${receiptDisplayName(f.name)}`}
                  disabled={busy || reading !== null}
                  onClick={() => readPhoto(f.name)}
                >
                  <ScanText />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                title="Télécharger l’original"
                aria-label={`Télécharger ${receiptDisplayName(f.name)}`}
                disabled={busy || reading !== null}
                onClick={() => void download(f.name)}
              >
                <Download className="h-4 w-4" />
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Supprimer"
                    disabled={busy || reading !== null}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Supprimer ce justificatif ?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Le fichier « {receiptDisplayName(f.name)} » et son texte extrait seront
                      définitivement supprimés du stockage. La fiche de l’objet sera conservée.
                      Téléchargez d’abord l’original si vous souhaitez en garder une copie.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={() => remove(f.name)}>Supprimer</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}
      {opened?.itemId === itemId && !isError && files.some((file) => file.name === opened.name) && (
        <PrivateFileDialog
          bucket="receipts"
          path={`${itemId}/${opened.name}`}
          label={receiptDisplayName(opened.name)}
          close={() => setOpened(null)}
          download={() => void download(opened.name)}
        />
      )}
      {reading && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Lecture du ticket… {progress} %
        </p>
      )}
      {preview && (
        <div className="mt-5 border-t pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xl">Texte du ticket</h3>
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
              Fermer
            </Button>
          </div>
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {receiptDisplayName(preview.name)}
          </p>
          <pre className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-sans text-sm">
            {preview.text}
          </pre>
        </div>
      )}
    </section>
  );
}
