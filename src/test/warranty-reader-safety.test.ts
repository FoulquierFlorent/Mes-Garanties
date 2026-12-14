import {describe,expect,it} from "vitest";
import {itemCoverage} from "@/components/HouseholdUi";
import {itemWarranties,itemWarrantySummaries,firstYearReminderForItem} from "@/lib/warranty";
import {withCommercialTerm} from "@/lib/commercial-warranty";
import {isArchived,upcomingDeadlines} from "@/lib/deadlines";
const legacy={id:"object",name:"TV",category:"Autre",purchase_date:"2024-01-31",warranty_months:24,alerts:["1m"],store_warranty_years:1};
describe("integrated warranty reader safety",()=>{
  it("does not claim expiration when a lifetime or unknown term remains",()=>{
    for(const term of [{mode:"lifetime",startDate:"2024-01-31"},{mode:"unknown"}] as const){
      const item={...legacy,warranty_details:withCommercialTerm({},"store",term)};
      expect(itemCoverage(item,"2027-01-01")).toEqual({end:null,status:null});
      expect(isArchived(item,"2027-01-01")).toBe(false);
    }
  });
  it("does not mark a future contract as current coverage",()=>{
    const item={...legacy,warranty_details:withCommercialTerm({},"store",{mode:"date",startDate:"2028-01-01",endDate:"2029-01-01"})};
    expect(itemCoverage(item,"2027-01-01").status).toBeNull();
    expect(itemCoverage(item,"2028-01-02")).toEqual({end:"2029-01-01",status:"active"});
  });
  it("keeps an invalid historic legal start uncertain instead of inventing a date",()=>{
    for(const start_date of ["2024-02-31","2024-13-01","unknown"]){
      const item={...legacy,warranty_details:{base:{start_date}}};
      expect(itemWarranties(item).some(w=>w.key==="base")).toBe(false);
      expect(itemWarrantySummaries(item,"2027-01-01").find(w=>w.key==="base")).toMatchObject({status:"unknown",end:null});
      expect(firstYearReminderForItem(item)).toBeNull();
      expect(upcomingDeadlines([item],"2024-01-01",Infinity).some(w=>w.warrantyKey==="base")).toBe(false);
      expect(isArchived(item,"2027-01-01")).toBe(false);
    }
  });
  it("retains normal historic whole-year terms and respects a disabled reminder",()=>{
    expect(itemWarranties(legacy).find(w=>w.key==="base")?.end).toBe("2026-01-31");
    expect(firstYearReminderForItem({...legacy,alerts:[]})).toBeNull();
    expect(itemCoverage(legacy,"2026-02-01")).toEqual({end:"2026-01-31",status:"expired"});
  });
});
