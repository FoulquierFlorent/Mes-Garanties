import { supabase } from "@/integrations/supabase/client";

/** Range un justificatif dans le dossier privé de l'objet, avec son texte lu si on le connaît. */
export async function uploadReceipt(itemId: string, file: File, text?: string): Promise<string> {
  if (file.size === 0) throw new Error("empty_receipt");
  const safe = file.name.replace(/[^\w.-]/g, "_");
  const name = `${crypto.randomUUID()}-${safe}`;
  // iOS Files can omit the MIME type for a valid PDF. Keep the original bytes,
  // but use the explicit content type after checking the PDF signature.
  const pdf = file.type.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
  let contentType = file.type || undefined;
  if (pdf) {
    const prefix = file.slice(0, 1024);
    const bytes =
      typeof prefix.arrayBuffer === "function"
        ? await prefix.arrayBuffer()
        : await new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              reader.result instanceof ArrayBuffer
                ? resolve(reader.result)
                : reject(new Error("file_read_failed"));
            reader.onerror = () => reject(new Error("file_read_failed"));
            reader.onabort = () => reject(new Error("file_read_aborted"));
            reader.readAsArrayBuffer(prefix);
          });
    const header = new TextDecoder().decode(bytes);
    if (!header.includes("%PDF-")) throw new Error("invalid_pdf");
    contentType = "application/pdf";
  }
  const { error } = await supabase.storage
    .from("receipts")
    .upload(`${itemId}/${name}`, file, contentType ? { contentType } : undefined);
  if (error) throw error;
  if (text && text.trim()) {
    try {
      const { error: ocrError } = await supabase.storage
        .from("receipts")
        .upload(
          `${itemId}/${name}.ocr.txt`,
          new Blob([text], { type: "text/plain;charset=utf-8" }),
        );
      if (ocrError) console.warn("Receipt OCR sidecar unavailable");
    } catch {
      console.warn("Receipt OCR sidecar unavailable");
    }
  }
  return name;
}

/** Hide only storage-generated prefixes, keeping the meaningful filename. */
export function receiptDisplayName(name: string): string {
  return (
    name.replace(
      /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{10,})-/i,
      "",
    ) || name
  );
}
