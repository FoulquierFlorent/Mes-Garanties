/** Only send a validated ISBN, never receipt contents or personal information. */
export function isbnCoverUrl(reference: string): string | undefined {
  const isbn = reference.replace(/[\s-]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(isbn)) {
    const sum = [...isbn].reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 3 : 1), 0);
    if (sum % 10 !== 0) return undefined;
  } else if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((n, digit, i) => n + (digit === "X" ? 10 : Number(digit)) * (10 - i), 0);
    if (sum % 11 !== 0) return undefined;
  } else return undefined;
  return `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
}
