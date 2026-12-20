import { expect, it } from "vitest";
import { itemCoverage } from "@/components/HouseholdUi";
import { protectedValue, applyQuickFilter, nextActiveEnd, isArchived } from "@/lib/deadlines";
import { buildInventoryCsv } from "@/lib/inventory-csv";
import { dueWarrantyAlertsForItem } from "@/lib/warranty-email";
import { itemWarranties, warrantyStatus } from "@/lib/warranty";

const oven = {
  id: "four",
  name: "Four",
  category: "Cuisine",
  household_id: null,
  price: 380,
  purchase_date: "2023-12-01",
  warranty_months: 24,
  extension_warranty_years: 1,
  warranty_details: { extension: { start_date: "2027-01-01" } },
};
it("la période non couverte apparaît aussi dans les filtres et le CSV", () => {
  const day = "2026-12-18";
  expect(itemCoverage(oven, day).status).toBe("upcoming");
  expect(protectedValue([oven], day).total).toBe(0);
  expect(nextActiveEnd(oven, day)).toBeNull();
  expect(isArchived(oven, day)).toBe(false);
  expect(applyQuickFilter([oven], "bientot", day)).toHaveLength(0);
  expect(buildInventoryCsv([oven], day)).toContain("À venir");
});
it("compte la valeur une seule fois du premier au dernier jour inclus", () => {
  for (const [day, cost] of [
    ["2026-12-31", 0],
    ["2027-01-01", 380],
    ["2028-01-01", 380],
    ["2028-01-02", 0],
  ] as const)
    expect(protectedValue([oven], day).total).toBe(cost);
  expect(itemCoverage(oven, "2025-11-29").status).toBe("soon");
});
it("respecte aussi les débuts de garantie de base et les années bissextiles", () => {
  const item = {
    ...oven,
    warranty_details: { base: { start_date: "2028-02-29" } },
    warranty_months: 12,
  };
  const warranty = itemWarranties(item)[0]!;
  expect(warranty.end).toBe("2029-02-28");
  expect(warrantyStatus(item, warranty, "2028-02-28")).toBe("upcoming");
  expect(warrantyStatus(item, warranty, "2028-02-29")).toBe("active");
});
it("ne réactive pas par e-mail une alerte désactivée", () => {
  expect(dueWarrantyAlertsForItem({ ...oven, alerts: [] }, "1m", "2027-12-01")).toBeNull();
  expect(
    dueWarrantyAlertsForItem({ ...oven, alerts: ["1m"] }, "1m", "2027-12-01")?.warranties,
  ).toHaveLength(1);
});
