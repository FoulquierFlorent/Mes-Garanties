import { describe, expect, it } from "vitest";
import { parseReceipt } from "@/lib/scan";

describe("receipt regression from staging feedback", () => {
  it("recognizes Tineco and a written French purchase date", () => {
    const result = parseReceipt("Amazon\nDate d'achat : 2 décembre 2026\nTineco FLOOR ONE i7 HotWash Aspirateur\nTOTAL 229,99 €");
    expect(result.brand).toBe("Tineco");
    expect(result.purchase_date).toBe("2026-12-02");
    expect(result.price).toBe("229.99");
  });
  it("rejects impossible written calendar dates", () => {
    expect(parseReceipt("Date d'achat : 31 février 2026").purchase_date).toBeUndefined();
  });
});
