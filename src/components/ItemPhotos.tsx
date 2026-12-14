import { PrivateFileDialog } from "@/components/PrivateFileDialog";
import { useNearViewport, usePrivatePreview } from "@/hooks/usePrivatePreview";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { uploadItemPhotos } from "@/lib/item-photos";
import { categoryImage } from "@/lib/category-images";
import { Button } from "@/components/ui/button";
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

export function PhotoPicker({
  files,
  onChange,
  disabled = false,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<{ file: File; url: string }[]>([]);
  useEffect(() => {
    const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(next);
    return () => next.forEach((p) => URL.revokeObjectURL(p.url));
  }, [files]);
  return (
    <div className="space-y-3">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <ImagePlus className="h-4 w-4" />
        Photos de l’objet
      </Button>
      <input
        ref={input}
        aria-label="Photos de l’objet"
        type="file"
        accept="image/*"
        multiple
        hidden
        disabled={disabled}
        onChange={(e) => {
          onChange([
            ...files,
            ...Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/")),
          ]);
          e.target.value = "";
        }}
      />
      {previews.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {previews.map((p, i) => (
            <li key={p.url} className="relative aspect-square overflow-hidden rounded-md border">
              <img src={p.url} alt={p.file.name} className="h-full w-full object-cover" />
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute right-1 top-1"
                disabled={disabled}
                aria-label={`Retirer la photo ${p.file.name}`}
                onClick={() => onChange(files.filter((_, k) => k !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Show an actual attached photo when available, otherwise the existing category illustration.
 * Fetch private signed URLs only for cards approaching the viewport.
 */
export function ItemThumbnail({ itemId, category }: { itemId: string; category: string }) {
  const { ref, visible } = useNearViewport();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { data: path, isError: photoError } = useQuery({
    queryKey: ["item-thumbnail", itemId],
    enabled: visible,
    staleTime: 300_000,
    queryFn: async () => {
      const storage = supabase.storage.from("item-photos");
      const { data, error } = await storage.list(itemId, {
        limit: 10,
        sortBy: { column: "created_at", order: "asc" },
      });
      if (error) throw error;
      const first = data?.find((f) => f.id);
      return first ? `${itemId}/${first.name}` : null;
    },
  });
  const { file, error } = usePrivatePreview(
    "item-photos",
    visible && !photoError && path ? path : null,
  );
  const actual = file && file.url !== failedUrl ? file.url : null;
  const source = actual ?? categoryImage(category);
  return (
    <span
      ref={ref}
      title={photoError || error ? "Photo temporairement indisponible" : undefined}
      className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted"
    >
      {source && (
        <img
          src={source}
          alt={actual ? "Photo jointe à l’objet" : ""}
          loading="lazy"
          width={40}
          height={40}
          className="h-full w-full object-cover"
          onError={() => {
            if (actual) setFailedUrl(actual);
          }}
        />
      )}
    </span>
  );
}

function SavedPhotoPreview({ path }: { path: string }) {
  const { ref, visible } = useNearViewport();
  const { file, error, retry } = usePrivatePreview("item-photos", visible ? path : null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <span ref={ref} className="block h-full w-full">
      {error || (file && failed === file.url) ? (
        <span className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center text-xs">
          Photo enregistrée, aperçu indisponible.
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFailed(null);
              retry();
            }}
          >
            Réessayer
          </Button>
        </span>
      ) : (
        file && (
          <button
            type="button"
            className="h-full w-full"
            aria-label="Agrandir la photo"
            onClick={() => setOpen(true)}
          >
            <img
              src={file.url}
              alt="Photo de l’objet"
              className="h-full w-full object-cover"
              onError={() => setFailed(file.url)}
            />
          </button>
        )
      )}
      {open && (
        <PrivateFileDialog
          bucket="item-photos"
          path={path}
          label="Photo de l’objet"
          close={() => setOpen(false)}
        />
      )}
    </span>
  );
}

export function ItemPhotos({ itemId }: { itemId: string }) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const key = ["item-photos", itemId];
  const { data: photos = [], isError } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const storage = supabase.storage.from("item-photos");
      const { data, error } = await storage.list(itemId);
      if (error) throw error;
      return data.filter((file) => file.id).map(({ name }) => ({ name }));
    },
    staleTime: 300000,
  });
  async function save() {
    setBusy(true);
    try {
      const failed = await uploadItemPhotos(itemId, pending);
      setPending(failed);
      await qc.invalidateQueries({ queryKey: key });
      await qc.invalidateQueries({ queryKey: ["item-thumbnail", itemId] });
      if (failed.length)
        toast.error("Certaines photos n’ont pas pu être envoyées. Vous pouvez réessayer.");
      else toast.success("Photos enregistrées");
    } catch {
      toast.error("Envoi des photos impossible");
    } finally {
      setBusy(false);
    }
  }
  async function remove(name: string) {
    const { error } = await supabase.storage.from("item-photos").remove([`${itemId}/${name}`]);
    if (error) {
      toast.error("Suppression impossible");
      return;
    }
    toast.success("Photo supprimée");
    await qc.invalidateQueries({ queryKey: key });
    await qc.invalidateQueries({ queryKey: ["item-thumbnail", itemId] });
  }
  return (
    <section className="mt-8 border-t py-6">
      <h2 className="mb-4 text-2xl">Photos de l’objet</h2>
      {isError && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          Impossible de charger les photos.
        </p>
      )}
      {!isError && photos.length > 0 && (
        <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.name} className="relative aspect-square overflow-hidden rounded-md border">
              <SavedPhotoPreview key={itemId} path={`${itemId}/${p.name}`} />
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    className="absolute right-1 top-1"
                    aria-label="Supprimer la photo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Supprimer cette photo ?</AlertDialogTitle>
                    <AlertDialogDescription>
                      La photo sera définitivement supprimée du stockage. La fiche de l’objet et ses
                      garanties seront conservées.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction onClick={() => remove(p.name)}>Supprimer</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}
      <PhotoPicker files={pending} onChange={setPending} disabled={busy} />
      {pending.length > 0 && (
        <Button className="mt-3" disabled={busy} onClick={save}>
          {busy ? "Envoi…" : "Enregistrer les photos"}
        </Button>
      )}
    </section>
  );
}
