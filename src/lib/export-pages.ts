// The storage limit applies before OCR sidecars are filtered out.
export async function collectPages<T>(
  read: (offset: number, limit: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  key: (row: T) => string,
) {
  const rows: T[] = [];
  const seen = new Set<string>();
  const limit = 100;
  for (;;) {
    const { data, error } = await read(rows.length, limit);
    if (error || !data) throw new Error("lecture_impossible");
    for (const row of data) {
      const id = key(row);
      if (seen.has(id)) throw new Error("liste_modifiee");
      seen.add(id);
      rows.push(row);
    }
    if (data.length < limit) return rows;
  }
}

export async function receiptNamesForExport(
  list: (options: {
    offset: number;
    limit: number;
    sortBy: { column: string; order: "asc" };
  }) => PromiseLike<{ data: { name: string }[] | null; error: unknown }>,
) {
  const rows = await collectPages(
    (offset, limit) => list({ offset, limit, sortBy: { column: "name", order: "asc" } }),
    (row) => row.name,
  );
  return rows
    .map((row) => row.name)
    .filter((name) => name !== ".emptyFolderPlaceholder" && !/\.ocr\.txt$/i.test(name));
}
