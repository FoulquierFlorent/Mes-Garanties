import { Capacitor, registerPlugin } from "@capacitor/core";
import { receiptPageLines } from "./receipt-pdf-layout";

interface ReceiptPDFPlugin {
  readText(options: { base64: string }): Promise<{ text: string; incomplete?: boolean }>;
}
const NativePDF = registerPlugin<ReceiptPDFPlugin>("MesGarantiesReceiptPDF");

export function isReceiptPdf(file: Pick<File, "name" | "type">): boolean {
  return file.type.toLowerCase() === "application/pdf" || /\.pdf$/i.test(file.name);
}

function decodePdfLiteral(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") { out += ch; continue; }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "\t";
    else if (next === "b") out += "\b";
    else if (next === "f") out += "\f";
    else if (next === "\n" || next === "\r") { if (next === "\r" && raw[i + 1] === "\n") i++; }
    else if (next >= "0" && next <= "7") {
      let oct = next;
      for (let j = 0; j < 2 && i + 1 < raw.length && raw[i + 1]! >= "0" && raw[i + 1]! <= "7"; j++) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += next;
    }
  }
  return out;
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length < 2) return "";
  const padded = clean.length % 2 === 1 ? clean + "0" : clean;
  const bytes: number[] = [];
  for (let i = 0; i < padded.length; i += 2) bytes.push(parseInt(padded.slice(i, i + 2), 16));
  if (bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length >= 4) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
    return out;
  }
  return bytes.map((b) => String.fromCharCode(b)).join("");
}

function extractTextOperators(content: string): string {
  const lines: string[] = [];
  const blocks = content.match(/BT[\s\S]*?ET/g) ?? [];
  for (const block of blocks) {
    let current = "";
    const tokenRe = /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ|\bT\*|\bTd\b|\bTD\b/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(block)) !== null) {
      if (m[1] !== undefined) {
        current += decodePdfLiteral(m[1]);
      } else if (m[2] !== undefined) {
        current += decodePdfHex(m[2]);
      } else if (m[3] !== undefined) {
        const arrRe = /\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]+)>/g;
        let am: RegExpExecArray | null;
        while ((am = arrRe.exec(m[3])) !== null) {
          if (am[1] !== undefined) current += decodePdfLiteral(am[1]);
          else if (am[2] !== undefined) current += decodePdfHex(am[2]);
        }
      } else if (current.trim()) {
        lines.push(current.trim());
        current = "";
      }
    }
    if (current.trim()) lines.push(current.trim());
  }
  return lines.join("\n").replace(/[ \t]{2,}/g, " ").trim();
}

async function inflateBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  for (const format of ["deflate", "deflate-raw"] as const) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      writer.write(new Uint8Array(bytes)).catch(() => {});
      writer.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); total += value.length; if (total > 12_000_000) return null; }
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) { merged.set(c, offset); offset += c.length; }
      return merged;
    } catch {
      // Try next format.
    }
  }
  return null;
}

/** Extracts selectable text locally from a PDF byte array (plain or FlateDecode streams). */
export async function extractPdfTextFromBytes(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 8 || bytes.length > 10_000_000) return "";
  const decoder = new TextDecoder("latin1");
  const raw = decoder.decode(bytes);
  if (!raw.startsWith("%PDF-")) return "";

  const parts: string[] = [];
  let pos = 0;
  while (pos < raw.length) {
    const streamIdx = raw.indexOf("stream", pos);
    if (streamIdx === -1) break;
    let start = streamIdx + 6;
    if (raw[start] === "\r" && raw[start + 1] === "\n") start += 2;
    else if (raw[start] === "\n" || raw[start] === "\r") start += 1;
    else { pos = start; continue; }

    const endIdx = raw.indexOf("endstream", start);
    if (endIdx === -1) break;
    const header = raw.slice(Math.max(0, streamIdx - 300), streamIdx);
    const slice = bytes.subarray(start, endIdx);
    let streamText = "";
    if (/\/FlateDecode\b/.test(header)) {
      const inflated = await inflateBytes(slice);
      if (inflated) streamText = decoder.decode(inflated);
    } else {
      streamText = decoder.decode(slice);
    }
    if (streamText) {
      const extracted = extractTextOperators(streamText);
      if (extracted) parts.push(extracted);
    }
    pos = endIdx + 9;
  }
  return parts.join("\n").trim();
}

function readFileBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("file_read_failed"));
    reader.readAsArrayBuffer(file);
  });
}

/** Decode fonts and coordinates using the bundled PDF.js worker, without uploading the file. */
async function readPdfJs(bytes: Uint8Array): Promise<{text:string;incomplete:boolean}> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { default: workerUrl } = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true,enableXfa:false});
  try {
    const doc = await task.promise;
    const pages:string[] = [];
    let incomplete = doc.numPages > 30;
    for (let n=1;n<=Math.min(doc.numPages,30);n++) {
      const page=await doc.getPage(n);
      try {
        const content=await page.getTextContent();
        const text=receiptPageLines(content.items.filter(item=>"str" in item));
        if (text.trim()) pages.push(text);
        else incomplete=true;
      } catch {incomplete=true;}
      finally {page.cleanup();}
    }
    return {text:pages.join("\n"),incomplete};
  } finally {await task.destroy();}
}

/** Native PDF text and limited scanned-page OCR. Older builds retain the original attachment. */
export async function readLocalReceiptPdf(file: File): Promise<{ text: string; incomplete: boolean }> {
  if (file.size > 10_000_000) return { text: "", incomplete: true };
  const bytes = await readFileBytes(file);
  // Prefer decoded text with reconstructed rows. Native OCR remains available for scanned pages.
  let decoded: {text:string;incomplete:boolean} | undefined;
  try {
    decoded = await readPdfJs(bytes);
    if (decoded.text && !decoded.incomplete) return decoded;
  } catch { /* Native reader and legacy text remain fallback options. */ }
  if (Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("MesGarantiesReceiptPDF")) {
    // Avoid spreading a large array onto the call stack.
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    try {
      const result = await NativePDF.readText({ base64: btoa(binary) });
      const nativeText = typeof result.text === "string" ? result.text.trim() : "";
      if (nativeText && (!decoded?.text || result.incomplete !== true)) return { text: nativeText, incomplete: result.incomplete === true };
    } catch {
      // A native reader failure must not discard the selectable text fallback.
    }
  }
  if (decoded?.text) return decoded;
  const text = await extractPdfTextFromBytes(bytes);
  return { text, incomplete: true };
}
