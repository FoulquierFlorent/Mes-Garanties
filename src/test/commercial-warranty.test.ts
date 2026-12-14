import { describe, expect, it } from "vitest";
import { commercialDraft, commercialExpiry, commercialStatus, isCivilDate, parseCommercialTerm, readCommercialTerm, termFromDraft, withCommercialTerm, type CommercialTerm } from "@/lib/commercial-warranty";
import { itemWarranties, type WarrantyItem } from "@/lib/warranty";
const legacy: WarrantyItem = { purchase_date: "2026-01-31", warranty_months: 24, store_warranty_years: 2, warranty_details: { store: { provider: "Vendeur", start_date: "2026-02-01", contract_file: "contract.pdf" }, base: { start_date: "2026-02-01" }, damage_theft_insurance: { contract_number: "synthetic" } } };
const months: CommercialTerm = { mode: "months", startDate: "2026-01-31", months: 3 };
describe("candidate commercial warranty terms", () => {
  it("preserves historical whole-year warranties and saved start dates", () => {
    expect(readCommercialTerm(legacy,"store")).toEqual({ state:"recorded", source:"legacy", term:{mode:"months",startDate:"2026-02-01",months:24} });
    expect(readCommercialTerm(legacy,"brand")).toEqual({state:"absent"});
  });
  it("supports three, six and thirty months with month-end clamping", () => {
    expect(commercialExpiry(months)).toBe("2026-04-30");
    expect(commercialExpiry({...months, months:6})).toBe("2026-07-31");
    expect(commercialExpiry({...months, months:30})).toBe("2028-07-31");
    expect(commercialExpiry({...months,startDate:"2028-02-29",months:12})).toBe("2029-02-28");
  });
  it("supports precise dates and considers the stated final day included", () => {
    const term = {mode:"date",startDate:"2026-01-01",endDate:"2027-01-15"} as const;
    expect(commercialExpiry(term)).toBe("2027-01-15");
    expect(commercialStatus({state:"recorded",source:"custom",term},"2027-01-15")).toBe("dated_active");
    expect(commercialStatus({state:"recorded",source:"custom",term},"2027-01-16")).toBe("expired");
  });
  it("never creates an expiry for lifetime or unknown coverage", () => {
    const lifetime = {mode:"lifetime",startDate:"2026-01-01"} as const;
    const unknown = {mode:"unknown"} as const;
    expect(commercialExpiry(lifetime)).toBeNull();
    expect(commercialExpiry(unknown)).toBeNull();
    expect(commercialStatus({state:"recorded",source:"custom",term:lifetime},"2027-01-01")).toBe("lifetime_declared");
    expect(commercialStatus({state:"recorded",source:"custom",term:unknown},"2027-01-01")).toBe("unknown");
  });
  it("does not label a future term as active", () => {
    expect(commercialStatus({state:"recorded",source:"custom",term:months},"2026-01-01")).toBe("future");
  });
  it("rejects nonexistent civil dates and backward dates", () => {
    expect(isCivilDate("2026-02-29")).toBe(false);
    expect(isCivilDate("2028-02-29")).toBe(true);
    expect(parseCommercialTerm({mode:"date",startDate:"2026-04-01",endDate:"2026-03-01"})).toBeNull();
    expect(parseCommercialTerm({mode:"months",startDate:"2026-04-31",months:1})).toBeNull();
  });
  it("rejects noninteger, negative, oversized durations and unrepresentable dates", () => {
    for (const n of [0,-1,0.5,1201,Infinity,NaN]) expect(parseCommercialTerm({...months,months:n})).toBeNull();
    expect(parseCommercialTerm({...months,startDate:"9999-12-31",months:1})).toBeNull();
  });
  it("merges custom terms without discarding existing legal, insurance and contract details", () => {
    const first = withCommercialTerm(legacy.warranty_details,"store",months);
    const second = withCommercialTerm(first,"brand",{mode:"lifetime",startDate:"2026-01-01"});
    expect(second["store"]).toEqual((legacy.warranty_details as Record<string,unknown>)["store"]);
    expect(second["base"]).toEqual((legacy.warranty_details as Record<string,unknown>)["base"]);
    expect(second["damage_theft_insurance"]).toEqual((legacy.warranty_details as Record<string,unknown>)["damage_theft_insurance"]);
    expect(readCommercialTerm({...legacy,warranty_details:second},"store")).toEqual({state:"recorded",term:months,source:"custom"});
    expect(readCommercialTerm({...legacy,warranty_details:second},"brand")).toEqual({state:"recorded",term:{mode:"lifetime",startDate:"2026-01-01"},source:"custom"});
    expect(itemWarranties({...legacy,warranty_details:second}).find(w=>w.key==="base")).toEqual(itemWarranties(legacy).find(w=>w.key==="base"));
  });
  it("does not reinterpret malformed custom data as old expiry", () => {
    expect(readCommercialTerm({...legacy,warranty_details:{commercial_terms_v1:{store:{mode:"date",startDate:"bad"}}}},"store")).toEqual({state:"invalid"});
  });
  it("refuses overwriting an unrecognized existing details envelope", () => {
    expect(()=>withCommercialTerm("old data","store",months)).toThrow();
    expect(()=>withCommercialTerm({commercial_terms_v1:null},"store",months)).toThrow();
  });
  it("preserves explicit unknown instead of reviving a legacy duration", () => {
    const details=withCommercialTerm(legacy.warranty_details,"store",{mode:"unknown"});
    expect(readCommercialTerm({...legacy,warranty_details:details},"store")).toEqual({state:"recorded",source:"custom",term:{mode:"unknown"}});
  });
  it("converts whole years to months, but rejects fractional or malformed input", () => {
    const draft=commercialDraft(null,"2026-01-01");
    expect(termFromDraft({...draft,mode:"years",duration:"5"})).toEqual({mode:"months",startDate:"2026-01-01",months:60});
    for (const duration of ["2.5","3e2","-1","","0"]) expect(termFromDraft({...draft,duration})).toBeNull();
    expect(termFromDraft({...draft,mode:"unknown",startDate:""})).toEqual({mode:"unknown"});
  });
});
