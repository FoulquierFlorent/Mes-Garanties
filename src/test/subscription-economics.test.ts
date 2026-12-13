import {describe,expect,it} from "vitest";
import {netMonthlyRevenue,cohortEconomics,portfolioEconomics,illustrativeAiAllowance,breakEvenPayingSubscriptions,type Cohort} from "../../experiments/cost-model/economics";
const solo:Cohort={plan:"solo",period:"monthly",subscriptions:100,vatRate:0.2,storeCommission:0.15,nonAiVariableCost:0.15,paidCalls:10,costPerPaidCall:0.05};
describe("offline subscription economics, assumptions not tariffs",()=>{
  it("uses the current app monthly and yearly prices with VAT before commission",()=>{
    expect(netMonthlyRevenue("solo","monthly",0.2,0.15)).toBeCloseTo(2.1179166667,8);
    expect(netMonthlyRevenue("solo","yearly",0.2,0.15)).toBeCloseTo(1.4751041667,8);
    expect(netMonthlyRevenue("famille","monthly",0.2,0.15)).toBeCloseTo(3.5345833333,8);
    expect(netMonthlyRevenue("famille","yearly",0.2,0.15)).toBeCloseTo(2.6556597222,8);
    expect(netMonthlyRevenue("titane","monthly",0.2,0.15)).toBeCloseTo(7.07625,8);
    expect(netMonthlyRevenue("titane","yearly",0.2,0.15)).toBeCloseTo(5.9021875,8);
    expect(netMonthlyRevenue("gratuit","monthly",0.2,0.15)).toBe(0);
  });
  it("does not multiply annual equivalent by twelve twice",()=>{
    expect(netMonthlyRevenue("solo","yearly",0,0)*12).toBeCloseTo(24.99,10);
  });
  it("models fee sensitivity without assuming actual Apple program approval",()=>{
    expect(netMonthlyRevenue("solo","monthly",0.2,0.30)).toBeLessThan(netMonthlyRevenue("solo","monthly",0.2,0.15));
  });
  it("includes the costs of free users and shared fixed costs",()=>{
    const free:Cohort={...solo,plan:"gratuit",subscriptions:900,nonAiVariableCost:0.05,paidCalls:0};
    const result=portfolioEconomics([solo,free],50);
    expect(result.revenue).toBeCloseTo(211.79166667,8);
    expect(result.variableCost).toBeCloseTo(110,8);
    expect(result.contribution).toBeCloseTo(51.79166667,8);
  });
  it("does not round per subscription before cohort totals",()=>{
    expect(cohortEconomics(solo).revenue).toBeCloseTo(211.79166667,8);
  });
  it("exposes a negative contribution instead of hiding unprofitable usage",()=>{
    expect(cohortEconomics({...solo,paidCalls:100}).contributionPerSubscription).toBeLessThan(0);
  });
  it("computes AI sensitivity as an illustration, including zero and unknown/unlimited count for zero cost",()=>{
    expect(illustrativeAiAllowance(2,0.2,0.05)).toEqual({budget:0.4,maxCalls:8});
    expect(illustrativeAiAllowance(2,0.2,0)).toEqual({budget:0.4,maxCalls:null});
    expect(illustrativeAiAllowance(0,0.2,0.05).maxCalls).toBe(0);
  });
  it("includes free users in homogeneous break-even calculation",()=>{
    expect(breakEvenPayingSubscriptions(50,900,0.05,1.5)).toBe(64);
    expect(breakEvenPayingSubscriptions(50,0,0,0)).toBeNull();
    expect(breakEvenPayingSubscriptions(50,0,0,-0.5)).toBeNull();
  });
  it("rejects missing, invalid, negative and nonfinite assumptions instead of treating them as zero",()=>{
    expect(()=>netMonthlyRevenue("solo","monthly",NaN,0.15)).toThrow();
    expect(()=>netMonthlyRevenue("solo","monthly",0.2,1.2)).toThrow();
    expect(()=>cohortEconomics({...solo,subscriptions:1.5})).toThrow();
    expect(()=>cohortEconomics({...solo,costPerPaidCall:-1})).toThrow();
    expect(()=>portfolioEconomics([solo],Infinity)).toThrow();
    expect(()=>illustrativeAiAllowance(2,0.2,NaN)).toThrow();
  });
});
