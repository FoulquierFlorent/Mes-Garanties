// Offline economic model. Not imported by the application; never sets
// prices, subscription rights, provider limits or actual budget policy.
import { FREE_PLAN, SOLO_PLAN, FAMILY_PLAN, TITANE_PLAN, type PlanId } from "../../src/lib/plans";

const plans = { gratuit: FREE_PLAN, solo: SOLO_PLAN, famille: FAMILY_PLAN, titane: TITANE_PLAN };
export type BillingPeriod = "monthly" | "yearly";
export type Cohort = {
  plan: PlanId;
  period: BillingPeriod;
  subscriptions: number;
  vatRate: number;
  storeCommission: number;
  /** All costs in EUR, per subscription per month. A household counts as one subscription. */
  nonAiVariableCost: number;
  paidCalls: number;
  costPerPaidCall: number;
};
export function nonNegative(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw Error("Invalid " + label);
  return value;
}
function fraction(value: number, label: string) {
  if (nonNegative(value,label) > 1) throw Error("Invalid " + label);
  return value;
}
function count(value: number,label:string) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid " + label);
  return value;
}
export function netMonthlyRevenue(plan: PlanId,period: BillingPeriod,vatRate: number,storeCommission: number):number{
  if (!Object.prototype.hasOwnProperty.call(plans,plan) || !["monthly","yearly"].includes(period)) throw Error("Invalid plan or period");
  const price = plans[plan][period] ?? 0;
  // Economic monthly equivalent, not a forecast of the payment date.
  return price / (period==="yearly"?12:1) / (1+fraction(vatRate,"VAT")) * (1-fraction(storeCommission,"commission"));
}
export function cohortEconomics(cohort:Cohort) {
  const subscriptions=count(cohort.subscriptions,"subscriptions");
  const revenuePerSubscription=netMonthlyRevenue(cohort.plan,cohort.period,cohort.vatRate,cohort.storeCommission);
  const aiPerSubscription=nonNegative(cohort.paidCalls,"paid calls")*nonNegative(cohort.costPerPaidCall,"cost per call");
  const variableCostPerSubscription=nonNegative(cohort.nonAiVariableCost,"other variable cost")+aiPerSubscription;
  const contributionPerSubscription=revenuePerSubscription-variableCostPerSubscription;
  return {subscriptions,revenuePerSubscription,aiPerSubscription,variableCostPerSubscription,contributionPerSubscription,
    revenue:subscriptions*revenuePerSubscription,variableCost:subscriptions*variableCostPerSubscription,
    contribution:subscriptions*contributionPerSubscription};
}
export function portfolioEconomics(cohorts:readonly Cohort[],fixedMonthlyCost:number){
  const fixed=nonNegative(fixedMonthlyCost,"fixed costs");
  const rows=cohorts.map(cohortEconomics);
  const revenue=rows.reduce((sum,row)=>sum+row.revenue,0);
  const variableCost=rows.reduce((sum,row)=>sum+row.variableCost,0);
  return {revenue,variableCost,fixedCost:fixed,contribution:revenue-variableCost-fixed};
}
/** Sensitivity calculation only: a maximum count at an assumed constant
 * per-call cost, not a safe production quota or a cost bound for AI models. */
export function illustrativeAiAllowance(netRevenue:number,allocationFraction:number,assumedCostPerCall:number){
  const budget=nonNegative(netRevenue,"revenue")*fraction(allocationFraction,"AI allocation");
  const cost=nonNegative(assumedCostPerCall,"assumed cost");
  if(cost===0) return {budget,maxCalls:null};
  // Reduce rounding artifacts at exact multiples without granting extra cents.
  const calls=Math.floor(budget/cost+1e-10);
  if(!Number.isSafeInteger(calls)) throw Error("Allowance exceeds safe range");
  return {budget,maxCalls:calls};
}
/** Minimum paying subscriptions when the paying cohort is homogeneous.
 * Costs for non-paying accounts are included explicitly. */
export function breakEvenPayingSubscriptions(fixedCost:number,freeAccounts:number,freeCostPerAccount:number,paidContribution:number):number|null{
  const total=nonNegative(fixedCost,"fixed cost")+count(freeAccounts,"free accounts")*nonNegative(freeCostPerAccount,"free account cost");
  if(!Number.isFinite(paidContribution))throw Error("Invalid paid contribution");
  if(paidContribution<=0)return null;
  const result=Math.ceil(total/paidContribution);
  if(!Number.isSafeInteger(result))throw Error("Break-even exceeds safe range");
  return result;
}
