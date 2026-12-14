import { describe, expect, it } from "vitest";
import { withCommercialTerm } from "@/lib/commercial-warranty";
import { itemWarranties, itemWarrantySummaries, warrantyReminderDate } from "@/lib/warranty";
import { isArchived, nextActiveEnd, protectedValue, upcomingDeadlines } from "@/lib/deadlines";
import { dueWarrantyAlertsForItem } from "@/lib/warranty-email";
import { buildInventoryCsv } from "@/lib/inventory-csv";
import { buildInsuranceRows } from "@/lib/insurance-pdf";
import { libraryItem } from "@/lib/document-library";
import type { Item } from "@/lib/items";

const legacy = { id:"fixture",name:"TV",category:"Autre",household_id:"fixture-household",user_id:"fixture-user",brand:null,store:null,order_number:null,price:100,purchase_date:"2024-01-31",warranty_months:24,store_warranty_years:5,alerts:["1m","6m"] };
const custom = (term: Parameters<typeof withCommercialTerm>[2]) => ({...legacy,warranty_details:withCommercialTerm({},"store",term)});
const dated = custom({mode:"months",startDate:"2026-01-31",months:3});
describe("commercial warranty reader integration", () => {
  it("uses the custom expiration instead of the previous whole-year deadline",()=>{
    expect(itemWarranties(dated).find(w=>w.key==="store")?.end).toBe("2026-04-30");
    expect(itemWarranties(legacy).find(w=>w.key==="store")?.end).toBe("2029-01-31");
    expect(itemWarranties(dated).find(w=>w.key==="base")).toEqual(itemWarranties(legacy).find(w=>w.key==="base"));
  });
  it("uses the same dates for calendar/deadline consumers and emails",()=>{
    const entries=upcomingDeadlines([dated],"2026-02-01",Infinity).filter(w=>w.warrantyKey==="store");
    expect(entries.map(x=>[x.kind,x.date])).toEqual([["1m","2026-03-30"],["end","2026-04-30"]]);
    expect(dueWarrantyAlertsForItem(dated,"1m","2026-03-30")?.warranties).toEqual([{key:"store",label:"Garantie magasin",end:"2026-04-30"}]);
    expect(dueWarrantyAlertsForItem(dated,"1m","2028-12-31")).toBeNull();
  });
  it("omits a new contract reminder before the start and respects disabled alerts",()=>{
    const warranty=itemWarranties(dated).find(w=>w.key==="store")!;
    expect(warrantyReminderDate(dated,warranty,"6m")).toBeNull();
    expect(dueWarrantyAlertsForItem({...dated,warranty_months:0},"6m","2025-10-30")).toBeNull();
    expect(dueWarrantyAlertsForItem({...dated,alerts:[]},"1m","2026-03-30")).toBeNull();
    expect(upcomingDeadlines([{...dated,alerts:[]}],"2026-02-01",Infinity).filter(w=>w.warrantyKey==="store").map(w=>w.kind)).toEqual(["end"]);
  });
  it("keeps lifetime and unknown contracts visible without an artificial expiry or archive",()=>{
    for(const term of [{mode:"lifetime",startDate:"2025-01-01"},{mode:"unknown"}] as const) {
      const row=custom(term);
      expect(itemWarranties(row).some(w=>w.key==="store")).toBe(false);
      expect(itemWarrantySummaries(row,"2027-01-01").find(w=>w.key==="store")).toMatchObject({end:null,status:term.mode==="lifetime"?"lifetime":"unknown"});
      expect(isArchived(row,"2027-01-01")).toBe(false);
      expect(nextActiveEnd(row,"2027-01-01")).toBeNull();
      expect(protectedValue([row],"2027-01-01").total).toBe(0);
      expect(dueWarrantyAlertsForItem(row,"1m","2028-12-31")).toBeNull();
    }
  });
  it("does not count a future custom term as active",()=>{
    const row=custom({mode:"date",startDate:"2027-01-01",endDate:"2027-01-31"});
    expect(itemWarrantySummaries(row,"2026-12-13").find(w=>w.key==="store")?.status).toBe("future");
    expect(nextActiveEnd(row,"2026-12-13")).toBeNull();
    expect(isArchived(row,"2026-12-13")).toBe(false);
    expect(protectedValue([row],"2026-12-13").active).toBe(0);
    expect(nextActiveEnd(row,"2027-01-01")).toBe("2027-01-31");
    expect(protectedValue([row],"2027-01-01").total).toBe(100);
  });
  it("does not revive a legacy deadline for malformed custom terms",()=>{
    const row={...legacy,warranty_details:{commercial_terms_v1:{store:{mode:"date",startDate:"bad"}}}};
    expect(itemWarranties(row).some(w=>w.key==="store")).toBe(false);
    expect(itemWarrantySummaries(row,"2027-01-01").find(w=>w.key==="store")?.status).toBe("unknown");
    expect(isArchived(row,"2027-01-01")).toBe(false);
  });
  it("exports the actual new date and declares lifetime and unknown without fake dates",()=>{
    const csv=buildInventoryCsv([dated,custom({mode:"lifetime",startDate:"2025-01-01"}),custom({mode:"unknown"})],"2026-03-01");
    expect(csv).toContain('"Garantie magasin";"2026-04-30";"Bientôt expirée"');
    expect(csv).toContain('"Garantie magasin";"";"À vie déclarée"');
    expect(csv).toContain('"Garantie magasin";"";"À vérifier"');
    expect(csv).not.toContain("2029-01-31");
  });
  it("keeps undated and future declarations out of a false expired insurance summary",()=>{
    for(const term of [{mode:"lifetime",startDate:"2025-01-01"},{mode:"unknown"},{mode:"date",startDate:"2028-01-01",endDate:"2028-02-01"}] as const){
      const row=custom(term) as unknown as Item;
      const result=buildInsuranceRows([row],"2027-01-01").rows[0]!;
      expect(result.overall).toBeNull();
      expect(result.warranties.some(w=>w.label==="Garantie magasin")).toBe(true);
      expect(libraryItem(row,"2027-01-01").coverage).toBe("unknown");
    }
  });
  it("preserves an explicitly unknown start date when reopening its editor", async()=>{
    const { commercialDraft }=await import("@/lib/commercial-warranty");
    expect(commercialDraft({mode:"unknown"},"2026-01-01").startDate).toBe("");
  });
});
