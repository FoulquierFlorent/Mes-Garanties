export type Choice = { id: string; name: string; owner: boolean };
const key = (uid: string) => "mg:foyer:" + uid;
const memory = new Map<string, string>();

export function rememberHousehold(uid: string, id: string | null) {
  const value = id ?? "private";
  memory.set(uid, value);
  try {
    sessionStorage.setItem(key(uid), value);
  } catch {
    /* Session en mémoire seule */
  }
}

export function chosenHousehold(uid: string, choices: Pick<Choice, "id">[]) {
  let value = memory.get(uid);
  try {
    value ??= sessionStorage.getItem(key(uid)) ?? undefined;
  } catch {
    /* Stockage désactivé */
  }
  // An expired selection must never silently redirect a write to another household.
  if (!value && choices.length === 1) return choices[0]!.id;
  return choices.find((c) => c.id === value)?.id ?? null;
}

export function scopedItems<T extends { household_id: string | null }>(
  items: T[],
  id: string | null,
) {
  return items.filter((item) => item.household_id === id);
}
