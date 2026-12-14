import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { usePrivatePreview, type PrivateBucket } from "@/hooks/usePrivatePreview";

export function PrivateFileDialog({
  bucket,
  path,
  label,
  close,
  download,
}: {
  bucket: PrivateBucket;
  path: string;
  label: string;
  close: () => void;
  download?: () => void;
}) {
  const { file, error, retry } = usePrivatePreview(bucket, path);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-auto">
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle className="break-all">{label}</DialogTitle>
          <DialogDescription className="sr-only">Aperçu privé du document</DialogDescription>
        </DialogHeader>
        {error || (file && failed === file.url) ? (
          <div role="alert">
            <p>Aperçu indisponible. Vérifiez votre accès au document.</p>
            <Button
              className="mt-3"
              variant="outline"
              onClick={() => {
                setFailed(null);
                retry();
              }}
            >
              Réessayer
            </Button>
          </div>
        ) : !file ? (
          <p role="status">Ouverture en cours…</p>
        ) : file.pdf ? (
          <iframe
            title={label}
            className="h-[62dvh] w-full"
            src={file.url}
            referrerPolicy="no-referrer"
          />
        ) : (
          <img
            alt={label}
            className="max-h-[65dvh] w-full object-contain"
            src={file.url}
            onError={() => setFailed(file.url)}
          />
        )}
        {download && (
          <Button variant="outline" onClick={download}>
            Télécharger l’original
          </Button>
        )}
        <Button onClick={close}>Fermer</Button>
      </DialogContent>
    </Dialog>
  );
}
