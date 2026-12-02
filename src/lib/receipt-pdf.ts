import { Capacitor, registerPlugin } from "@capacitor/core";

interface ReceiptPDFPlugin {
  readText(options: { base64: string }): Promise<{ text: string; incomplete?: boolean }>;
}
const NativePDF = registerPlugin<ReceiptPDFPlugin>("MesGarantiesReceiptPDF");

export function isReceiptPdf(file: Pick<File, "name" | "type">): boolean {
  return file.type.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Native PDF text and limited scanned-page OCR. Older builds retain the original attachment. */
export async function readLocalReceiptPdf(file: File): Promise<{ text: string; incomplete: boolean }> {
  if (Capacitor.getPlatform() !== "ios" || !Capacitor.isPluginAvailable("MesGarantiesReceiptPDF")) return { text: "", incomplete: true };
  if (file.size > 10_000_000) return { text: "", incomplete: true };
  const data = await file.arrayBuffer();
  const bytes = new Uint8Array(data);
  // Avoid spreading a large array onto the call stack.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  const result = await NativePDF.readText({ base64: btoa(binary) });
  return { text: typeof result.text === "string" ? result.text.trim() : "", incomplete: result.incomplete === true };
}
