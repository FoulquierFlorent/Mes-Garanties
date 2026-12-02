import { supabase } from "@/integrations/supabase/client";

/** Range un justificatif dans le dossier privé de l'objet, avec son texte lu si on le connaît. */
export async function uploadReceipt(itemId: string, file: File, text?: string): Promise<string> {
  const safe = file.name.replace(/[^\w.\-]/g, "_");
  const name = `${crypto.randomUUID()}-${safe}`;
  // iOS Files can omit the MIME type for a valid PDF. Keep the original bytes,
  // but use the explicit content type after checking the PDF signature.
  const pdf = file.type.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
  let contentType = file.type || undefined;
  if (pdf) {
    const header = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer());
    if (!header.includes("%PDF-")) throw new Error("invalid_pdf");
    contentType = "application/pdf";
  }
  const { error } = await supabase.storage.from("receipts").upload(`${itemId}/${name}`, file, contentType ? { contentType } : undefined);
  if (error) throw error;
  if (text && text.trim()) {
    try {
      const { error: ocrError } = await supabase.storage
        .from("receipts")
        .upload(`${itemId}/${name}.ocr.txt`, new Blob([text], { type: "text/plain;charset=utf-8" }));
      if (ocrError) console.warn("Receipt OCR sidecar unavailable");
    } catch { console.warn("Receipt OCR sidecar unavailable"); }
  }
  return name;
}
