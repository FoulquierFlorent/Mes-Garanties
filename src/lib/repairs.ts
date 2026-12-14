import type { Json } from "@/integrations/supabase/types";
import { isCivilDate } from "@/lib/commercial-warranty";
export type RepairType = "legal" | "commercial" | "paid" | "replacement" | "other";
export const REPAIR_TYPES: Record<RepairType, string> = {
  legal: "Réparation sous garantie légale de conformité",
  commercial: "Réparation sous garantie commerciale",
  paid: "Réparation payante hors garantie",
  replacement: "Remplacement du produit",
  other: "Autre intervention",
};
export interface Repair {
  id: string; type: RepairType; failureDate?: string; problem?: string; requestDate?: string;
  dropDate?: string; returnDate?: string; repairer?: string; amount?: number; partsWarrantyMonths?: number;
}
export function parseRepairs(v: unknown): Repair[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isRepairRecord);
}

function isRepairRecord(r:unknown):r is Repair{
  if(!r||typeof r!=="object"||Array.isArray(r))return false;
  const row=r as Record<string,unknown>;
  return typeof row["id"]==="string"&&row["id"].length>0&&typeof row["type"]==="string"&&
    Object.prototype.hasOwnProperty.call(REPAIR_TYPES,row["type"])&&
    ["failureDate","requestDate","dropDate","returnDate","problem","repairer"].every(k=>row[k]==null||typeof row[k]==="string")&&
    ["amount","partsWarrantyMonths"].every(k=>row[k]==null||(typeof row[k]==="number"&&Number.isFinite(row[k])));
}
const repairFields=["id","type","failureDate","problem","requestDate","dropDate","returnDate","repairer","amount","partsWarrantyMonths"] as const;
/** Preserve every untouched raw entry, including data unknown to this
 * version. An edit changes only one unambiguous known intervention. */
export function changeRepairHistory(raw:unknown,change:{kind:"add"|"edit";repair:Repair}|{kind:"remove";id:string}):NonNullable<Json>{
  if(!Array.isArray(raw))throw Error("Historique à vérifier");
  const id=change.kind==="remove"?change.id:change.repair.id;
  if(!id)throw Error("Intervention non identifiée");
  const indexes=raw.flatMap((row,index)=>row&&typeof row==="object"&&!Array.isArray(row)&&row.id===id?[index]:[]);
  if(change.kind==="add"){
    if(indexes.length||!isRepairRecord(change.repair)||repairInputError(change.repair))throw Error("Intervention invalide");
    return [...raw,JSON.parse(JSON.stringify(change.repair))] as NonNullable<Json>;
  }
  if(indexes.length!==1||!isRepairRecord(raw[indexes[0]!]))throw Error("Intervention ambiguë");
  const index=indexes[0]!;
  if(change.kind==="remove")return raw.filter((_row,i)=>i!==index) as NonNullable<Json>;
  if(!isRepairRecord(change.repair)||repairInputError(change.repair))throw Error("Intervention invalide");
  const next={...raw[index]};
  // Explicit clearing must clear known fields, but never unrelated metadata.
  for(const field of repairFields){delete next[field];const value=change.repair[field];if(value!==undefined)next[field]=value;}
  return raw.map((row,i)=>i===index?next:row) as NonNullable<Json>;
}
export function repairHistoryNeedsReview(raw:unknown):boolean{
  if(raw==null)return false;
  if(!Array.isArray(raw))return true;
  const seen=new Set<string>();
  for(const row of raw){
    if(!isRepairRecord(row)||seen.has(row.id))return true;
    seen.add(row.id);
    if((row.type==="legal"||row.type==="replacement")&&repairDateError(row))return true;
  }
  return false;
}
function repairDateError(repair:Repair):string|null{
  const dates=[repair.failureDate,repair.requestDate,repair.dropDate,repair.returnDate];
  for(const value of dates){
    if(value!=null&&value!==""&&!isCivilDate(value))return "Vérifiez les dates de l’intervention.";
  }
  const known=dates.filter(isCivilDate);
  if(known.some((value,index)=>index>0&&value<known[index-1]!))
    return "Les dates de l’intervention ne sont pas dans l’ordre chronologique.";
  return null;
}

const d = (s: string) => new Date(`${s}T00:00:00Z`);
// Validate both candidate dates before comparing them. ISO extended-year
// strings begin with '+' and must not participate in civil-date ordering.
const iso = (x: Date) => {
  const value=x.toISOString().split("T")[0];
  if(!isCivilDate(value))throw Error("Date hors plage");
  return value;
};
function addMonths(s: string, m: number) {
  const x = d(s);
  const day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() + m);
  const lastDay = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, lastDay));
  return iso(x);
}
function addDays(s: string, n: number) { const x = d(s); x.setUTCDate(x.getUTCDate() + n); return iso(x); }
const days = (a: string, b: string) => Math.max(0, Math.round((d(b).getTime() - d(a).getTime()) / 86400000));

/** Fin ajustée de la garantie légale : +6 mois par réparation légale (période d'immobilisation incluse, non cumulée),
 * nouveau délai de 24 mois après un remplacement. Les réparations payantes ne prolongent jamais l'appareil. */
export function adjustedLegalEnd(baseEnd: string | null, repairs: Repair[]): string | null {
  if (!baseEnd || !isCivilDate(baseEnd) || repairHistoryNeedsReview(repairs)) return null;
  let end = baseEnd;
  const sorted = repairs.filter(r=>r.type==="legal"||r.type==="replacement").sort((a,b)=>(a.returnDate??"").localeCompare(b.returnDate??""));
  try{
    for(const r of sorted){
      if(!r.returnDate)continue;
      if(r.type==="replacement")end=addMonths(r.returnDate,24);
      else{
        const start=r.requestDate??r.dropDate;
        const immobilised=start?days(start,r.returnDate):0;
        const extended=addMonths(end,6),withImmobilisation=addDays(end,immobilised);
        end=extended>withImmobilisation?extended:withImmobilisation;
      }
      if(!isCivilDate(end))return null;
    }
    return end;
  }catch{return null;}
}
export function partsWarrantyEnd(r: Repair): string | null {
  if(r.type!=="paid"||!isCivilDate(r.returnDate)||typeof r.partsWarrantyMonths!=="number"||!Number.isSafeInteger(r.partsWarrantyMonths)||r.partsWarrantyMonths<1||r.partsWarrantyMonths>1200)return null;
  try{const end=addMonths(r.returnDate,r.partsWarrantyMonths);return isCivilDate(end)?end:null;}catch{return null;}
}

/** Validate new/edited entries without changing existing legal calculations or history. */
export function repairInputError(repair: Repair): string | null {
  const dateError=repairDateError(repair);if(dateError)return dateError;
  if (repair.amount !== undefined && (!Number.isFinite(repair.amount) || repair.amount < 0)) return "Le montant payé doit être positif ou nul.";
  if (repair.partsWarrantyMonths !== undefined && (!Number.isSafeInteger(repair.partsWarrantyMonths) || repair.partsWarrantyMonths <= 0 || repair.partsWarrantyMonths > 1200)) return "Indiquez une durée de réparation en mois entiers positifs.";
  return null;
}
