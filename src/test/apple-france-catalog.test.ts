import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SOLO_PLAN, FAMILY_PLAN, TITANE_PLAN } from "@/lib/plans";

const swift = readFileSync("ios/App/App/AppDelegate.swift", "utf8");
const nativeIds = Array.from(
  swift.matchAll(/"(com\.mesgaranties\.app\.\w+\.(?:monthly|yearly))"/g),
  (match) => match[1],
);
const offers = [
  ["solo", SOLO_PLAN, 299, 2499],
  ["famille", FAMILY_PLAN, 499, 4499],
  ["titane", TITANE_PLAN, 999, 9999],
] as const;
it("déclare exactement six références iOS distinctes", () => {
  expect(nativeIds).toHaveLength(6);
  expect(new Set(nativeIds).size).toBe(6);
});
it.each(offers)("aligne %s sur les deux tarifs français attendus", (slug, plan, month, year) => {
  expect(plan.monthly).toEqual(month / 100);
  expect(plan.yearly).toEqual(year / 100);
  for (const period of ["monthly", "yearly"]) {
    expect(nativeIds).toContain(`com.mesgaranties.app.${slug}.${period}`);
  }
});
