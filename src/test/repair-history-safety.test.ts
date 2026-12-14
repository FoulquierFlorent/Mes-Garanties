import {describe,expect,it} from "vitest";
import {changeRepairHistory,repairHistoryNeedsReview,partsWarrantyEnd,repairInputError,adjustedLegalEnd,parseRepairs} from "@/lib/repairs";
import {itemWarranties,itemWarrantySummaries} from "@/lib/warranty";
const historical=[{id:"r1",type:"paid",amount:10,legacyEvidence:"keep"},{id:"unknown",type:"old-format",data:{proof:"keep"}}];
describe("historic repairs preservation",()=>{
  it("preserves unreadable entries and unknown attributes during a targeted edit",()=>{
    expect(changeRepairHistory(historical,{kind:"edit",repair:{id:"r1",type:"paid",amount:12}})).toEqual([{id:"r1",type:"paid",amount:12,legacyEvidence:"keep"},historical[1]]);
    expect(changeRepairHistory(historical,{kind:"remove",id:"r1"})).toEqual([historical[1]]);
    expect(historical[0]?.amount).toBe(10);
  });
  it("refuses ambiguous IDs, malformed arrays and unrecognized records",()=>{
    expect(()=>changeRepairHistory([historical[0],historical[0]],{kind:"remove",id:"r1"})).toThrow();
    expect(()=>changeRepairHistory({}, {kind:"add",repair:{id:"r2",type:"paid"}})).toThrow();
    expect(()=>changeRepairHistory(historical,{kind:"remove",id:"unknown"})).toThrow();
    expect(parseRepairs([{id:"x",type:"constructor"}])).toEqual([]);
  });
  it("does not calculate an expiration from inconsistent historical repair dates",()=>{
    const item={purchase_date:"2024-01-01",warranty_months:24,repairs:[{id:"r",type:"legal",returnDate:"2025-02-31"}]};
    expect(repairHistoryNeedsReview(item.repairs)).toBe(true);
    expect(itemWarranties(item)).toEqual([]);
    expect(itemWarrantySummaries(item,"2026-01-01")[0]).toMatchObject({key:"base",status:"unknown",end:null});
    expect(adjustedLegalEnd("2026-01-01",parseRepairs(item.repairs))).toBeNull();
  });
  it("refuses an invalid paid repair term and inverted dates",()=>{
    expect(partsWarrantyEnd({id:"r",type:"paid",returnDate:"2025-02-31",partsWarrantyMonths:12})).toBeNull();
    expect(repairInputError({id:"r",type:"legal",failureDate:"2026-02-01",requestDate:"2026-01-01"})).not.toBeNull();
    expect(repairInputError({id:"r",type:"paid",partsWarrantyMonths:1201})).not.toBeNull();
  });
});

it("keeps malformed legacy values out of the rendering model and refuses overflowing dates",()=>{
  const broken=[{id:"old",type:"paid",problem:{private:"keep"},returnDate:123}];
  expect(parseRepairs(broken)).toEqual([]);
  expect(repairHistoryNeedsReview(broken)).toBe(true);
  expect(changeRepairHistory(broken,{kind:"add",repair:{id:"new",type:"paid"}})).toEqual([...broken,{id:"new",type:"paid"}]);
  expect(adjustedLegalEnd("9999-12-31",[{id:"r",type:"legal",returnDate:"9999-12-30"}])).toBeNull();
});

it("refuses overflowing replacement and paid repair dates, but preserves a valid end of month",()=>{
  expect(adjustedLegalEnd("9998-12-31",[{id:"r",type:"replacement",returnDate:"9999-01-31"}])).toBeNull();
  expect(partsWarrantyEnd({id:"r",type:"paid",returnDate:"9999-12-31",partsWarrantyMonths:1})).toBeNull();
  expect(partsWarrantyEnd({id:"r",type:"paid",returnDate:"2028-01-31",partsWarrantyMonths:1})).toBe("2028-02-29");
});
