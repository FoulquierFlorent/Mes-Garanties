import type { Item } from "@/lib/items";
import type { DocumentAccessSnapshot } from "@/lib/document-backup-access";
import { receiptDisplayName } from "@/lib/receipt-upload";
import { itemWarrantySummaries } from "@/lib/warranty";

export const LIBRARY_ITEM_PAGE = 20;
export const LIBRARY_FILE_PAGE = 100;
export const LIBRARY_MAX_FILE_PAGES = 5;

export type LibraryCoverage = "active" | "expired" | "unknown";
export type LibraryFileType = "pdf" | "image" | "other";
export type LibraryItem = {
  id: string; access: DocumentAccessSnapshot; name: string; category: string; brand: string | null; store: string | null;
  purchaseDate: string; orderNumber: string | null; shared: boolean; coverage: LibraryCoverage;
};
export type LibraryFile = { name: string; id: string | null; size: number | null };
export type LibraryEntry = {
  item: LibraryItem; storageName: string; name: string; kind: LibraryFileType; size: number | null;
};
export type LibraryFolder = {
  item: LibraryItem; entries: LibraryEntry[]; complete: boolean;
};

export function libraryItem(item: Item, today: string): LibraryItem {
  let coverage: LibraryCoverage = "unknown";
  try {
    const warranties = itemWarrantySummaries(item, today);
    if (warranties.some(w => w.status === "active" || w.status === "soon")) coverage = "active";
    else if (warranties.length && warranties.every(w => w.status === "expired")) coverage = "expired";
  } catch { /* Missing or malformed historic dates must not hide documents. */ }
  return {
    id: item.id, access: { id: item.id, user_id: item.user_id, household_id: item.household_id }, name: item.name, category: item.category, brand: item.brand, store: item.store,
    purchaseDate: item.purchase_date, orderNumber: item.order_number,
    shared: Boolean(item.household_id), coverage,
  };
}

export function validLibraryPathPart(value: string): boolean {
  return Boolean(value && value !== "." && value !== ".." && !/[\\/\u0000-\u001f\u007f]/.test(value));
}

export function libraryFileType(name: string): LibraryFileType {
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.(?:jpe?g|png|heic|heif|webp|gif|bmp|tiff?|avif)$/i.test(name)) return "image";
  return "other";
}

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function filterLibrary(entries: LibraryEntry[], query: string, type: LibraryFileType | "all", coverage: LibraryCoverage | "all"): LibraryEntry[] {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (type !== "all" && entry.kind !== type) return false;
    if (coverage !== "all" && entry.item.coverage !== coverage) return false;
    const i = entry.item;
    const hay = normalize([entry.name, i.name, i.category, i.brand, i.store, i.orderNumber, i.purchaseDate].filter(Boolean).join(" "));
    return words.every((word) => hay.includes(word));
  }).sort((a, b) => b.item.purchaseDate.localeCompare(a.item.purchaseDate) || a.item.name.localeCompare(b.item.name, "fr") || a.name.localeCompare(b.name, "fr"));
}

/** Read the flat legacy receipt folder, with an explicit incomplete state. Never return OCR sidecars as receipts. */
export async function collectLibraryFolder(
  item: LibraryItem,
  list: (offset: number, limit: number) => Promise<LibraryFile[]>,
  check: () => void = () => {},
): Promise<LibraryFolder> {
  const entries: LibraryEntry[] = [];
  const seen = new Set<string>();
  let complete = true;
  for (let pageIndex = 0; pageIndex < LIBRARY_MAX_FILE_PAGES; pageIndex++) {
    check();
    let page: LibraryFile[];
    try { page = await list(pageIndex * LIBRARY_FILE_PAGE, LIBRARY_FILE_PAGE); }
    catch {
      check();
      return { item, entries, complete: false };
    }
    check();
    if (page.length > LIBRARY_FILE_PAGE) return { item, entries, complete: false };
    for (const file of page) {
      if (file.name === ".emptyFolderPlaceholder") continue;
      if (!validLibraryPathPart(file.name) || file.id === null || seen.has(file.name)) {
        complete = false;
        continue;
      }
      seen.add(file.name);
      if (file.name.endsWith(".ocr.txt")) continue;
      entries.push({
        item, storageName: file.name, name: receiptDisplayName(file.name),
        kind: libraryFileType(file.name), size: file.size,
      });
    }
    if (page.length < LIBRARY_FILE_PAGE) return { item, entries, complete };
  }
  // The client must not imply that a capped listing contains every document.
  return { item, entries, complete: false };
}

export function mergeLibraryFolders(previous: LibraryFolder[], next: LibraryFolder[]): LibraryFolder[] {
  const map = new Map(previous.map((folder) => [folder.item.id, folder]));
  for (const folder of next) map.set(folder.item.id, folder);
  return [...map.values()];
}
