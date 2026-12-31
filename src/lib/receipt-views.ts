/** Keep the top-to-bottom order and remove exact OCR overlaps at page boundaries. */
export function joinReceiptViews(pages: string[]) {
  const lines: string[] = [];
  const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  for (const page of pages) {
    const next = page.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    let count = Math.min(next.length, lines.length, 100);
    while (count > 0) {
      const match = next.slice(0, count).every((s, i) => key(s) === key(lines[lines.length - count + i]!));
      if (match && (count > 1 || next[0]!.length >= 6)) break;
      count--;
    }
    lines.push(...next.slice(count));
  }
  return lines.join("\n");
}
