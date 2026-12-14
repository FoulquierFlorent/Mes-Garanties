import type { Item } from "@/lib/items";
import { buildInventoryCsv } from "@/lib/inventory-csv";
import { receiptDisplayName } from "@/lib/receipt-upload";

export const BACKUP_LIMITS = { items: 100, files: 250, bytes: 32 * 1024 * 1024 } as const;
export type BackupBucket = "receipts" | "item-photos";
export type BackupFile = { name: string; size: number | null; isFolder: boolean };
export type BackupSource = {
  list: (bucket: BackupBucket, itemId: string, offset: number, limit: number) => Promise<BackupFile[]>;
  download: (bucket: BackupBucket, path: string) => Promise<Blob>;
};
export type BackupProgress = { phase: "listing" | "downloading" | "packing"; done: number; total: number };

export class BackupError extends Error {
  constructor(public readonly code: "selection" | "access" | "listing" | "size" | "limit" | "changed" | "download" | "cancelled") {
    super(code);
    this.name = "BackupError";
  }
}

export function checkBackupSignal(signal?: AbortSignal): void {
  if (signal?.aborted) throw new BackupError("cancelled");
}

export function validateBackupSelection(ids: readonly string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.length > BACKUP_LIMITS.items ||
      unique.length !== ids.length || unique.some((id) => !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
    throw new BackupError("selection");
  }
  return unique;
}

function safePart(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 130) || "document";
}

type PlannedFile = {
  itemId: string; bucket: BackupBucket; name: string; size: number; archivePath: string;
};

function exportItem(i: Item) {
  // Export the selected object's information, not profile/authentication or internal membership data.
  return {
    id: i.id, name: i.name, category: i.category, brand: i.brand, store: i.store,
    price: i.price, purchase_date: i.purchase_date, order_date: i.order_date, order_number: i.order_number,
    description: i.description, notes: i.notes, alerts: i.alerts,
    warranty_months: i.warranty_months, store_warranty_years: i.store_warranty_years,
    brand_warranty_years: i.brand_warranty_years, constructor_warranty_years: i.constructor_warranty_years,
    extension_warranty_years: i.extension_warranty_years, repair_warranty_years: i.repair_warranty_years,
    warranty_details: i.warranty_details, repairs: i.repairs, return_status: i.return_status,
    return_sent_date: i.return_sent_date, return_tracking: i.return_tracking, return_notes: i.return_notes,
    receipt_summary: i.receipt_summary,
  };
}

/** A read-only archive of explicitly selected, authorized items, built locally.
 * No partial ZIP is returned: every listed file must be retrieved with its listed size.
 * The storage layout is deliberately restricted to the existing flat item directories.
 */
export async function buildDocumentBackup(
  items: Item[], source: BackupSource, options: { today: string; signal?: AbortSignal; onProgress?: (p: BackupProgress) => void },
): Promise<{ blob: Blob; fileCount: number; sourceBytes: number }> {
  validateBackupSelection(items.map((item) => item.id));
  const { signal, onProgress } = options;
  const planned: PlannedFile[] = [];
  let sourceBytes = 0;
  let listed = 0;
  for (const [index, item] of items.entries()) {
    const dir = String(index + 1).padStart(3, "0") + "-" + safePart(item.name);
    for (const bucket of ["receipts", "item-photos"] as const) {
      const seen = new Set<string>();
      const pageSize = 100;
      for (let offset = 0; ; offset += pageSize) {
        checkBackupSignal(signal);
        if (offset >= 400) throw new BackupError("limit");
        let page: BackupFile[];
        try { page = await source.list(bucket, item.id, offset, pageSize); }
        catch (error) { if (error instanceof BackupError) throw error; throw new BackupError("listing"); }
        checkBackupSignal(signal);
        if (page.length > pageSize) throw new BackupError("listing");
        for (const file of page) {
          if (file.name === ".emptyFolderPlaceholder") continue;
          if (!file.name || file.name === "." || file.name === ".." ||
              /[\\/\u0000-\u001f]/.test(file.name) || file.isFolder || seen.has(file.name)) {
            throw new BackupError("listing");
          }
          seen.add(file.name);
          if (file.size === null || !Number.isSafeInteger(file.size) || file.size < 0) throw new BackupError("size");
          sourceBytes += file.size;
          if (sourceBytes > BACKUP_LIMITS.bytes || planned.length >= BACKUP_LIMITS.files) throw new BackupError("limit");
          const kind = bucket === "item-photos" ? "photos" : file.name.endsWith(".ocr.txt") ? "textes-extraits" : "justificatifs";
          planned.push({
            itemId: item.id, bucket, name: file.name, size: file.size,
            archivePath: "objets/" + dir + "/" + kind + "/" + String(planned.length + 1).padStart(3, "0") + "-" + safePart(receiptDisplayName(file.name)),
          });
        }
        if (page.length < pageSize) break;
      }
    }
    onProgress?.({ phase: "listing", done: ++listed, total: items.length });
  }

  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const [index, file] of planned.entries()) {
    checkBackupSignal(signal);
    let blob: Blob;
    try { blob = await source.download(file.bucket, file.itemId + "/" + file.name); }
    catch (error) { if (error instanceof BackupError) throw error; throw new BackupError("download"); }
    checkBackupSignal(signal);
    if (blob.size !== file.size) throw new BackupError("changed");
    zip.file(file.archivePath, blob);
    onProgress?.({ phase: "downloading", done: index + 1, total: planned.length });
  }
  zip.file("inventaire.csv", buildInventoryCsv(items, options.today));
  zip.file("objets.json", JSON.stringify(items.map(exportItem), null, 2));
  zip.file("sommaire.json", JSON.stringify({
    formatVersion: 1, exportedAt: new Date().toISOString(), scope: "Objets sélectionnés et fichiers accessibles",
    itemCount: items.length, fileCount: planned.length, sourceBytes,
    files: planned.map(({ itemId, bucket, name, size, archivePath }) => ({ itemId, bucket, originalName: name, bytes: size, path: archivePath })),
  }, null, 2));
  zip.file("LISEZ-MOI.txt", "Mes Garanties — copie personnelle de secours\n\nCette archive contient les fiches sélectionnées, les fichiers originaux accessibles et les éventuels textes extraits. Elle n'est ni chiffrée, ni une sauvegarde transactionnelle, ni un fichier de restauration automatique. Elle peut contenir des documents partagés du foyer : conservez-la dans un espace privé. Les documents déjà inaccessibles et les objets non sélectionnés n'en font pas partie. Le sommaire répertorie les fichiers copiés et leur taille.\n");
  checkBackupSignal(signal);
  onProgress?.({ phase: "packing", done: planned.length, total: planned.length });
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  checkBackupSignal(signal);
  return { blob, fileCount: planned.length, sourceBytes };
}
