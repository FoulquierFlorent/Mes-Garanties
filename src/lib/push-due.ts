import {
  itemWarranties,
  alertDate,
  warrantyDetail,
  daysLeft,
  ALERT_OPTIONS,
  type WarrantyItem,
} from "./warranty";
type Row = WarrantyItem & { alerts: string[] | null; user_id: string; household_id: string | null };
export function dueUsers(
  items: Row[],
  members: { user_id: string; household_id: string }[],
  today: string,
) {
  const users = new Set<string>(),
    homes = new Set<string>();
  for (const i of items) {
    const leads = ALERT_OPTIONS.filter((a) => i.alerts?.includes(a.key));
    if (
      !leads.length ||
      !itemWarranties(i).some(
        (w) =>
          daysLeft(warrantyDetail(i, w.key).start_date || i.purchase_date, today) <= 0 &&
          leads.some((a) => alertDate(w.end, a.key) === today),
      )
    )
      continue;
    if (i.household_id) homes.add(i.household_id);
    else users.add(i.user_id);
  }
  for (const m of members) if (homes.has(m.household_id)) users.add(m.user_id);
  return users;
}
