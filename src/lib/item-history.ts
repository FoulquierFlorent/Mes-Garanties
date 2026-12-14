import { parseCommercialTerm, isCivilDate } from "@/lib/commercial-warranty";
import { WARRANTY_LABELS } from "@/lib/warranty";
type JournalChange = { key: string; label: string; before?: string; after?: string };
export type HistoryEvent = { revision: number; actorId: string; changedAt: string; changes: JournalChange[] };
export type HistoryPage = { events: HistoryEvent[]; complete: boolean };
const record = (v: unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = new Set(["store","brand","constructor","extension","repair"]);
const labels: Record<string,string> = {
  price:"Prix d’achat",purchase_date:"Date d’achat",order_date:"Date de commande",order_number:"Référence de facture modifiée",
  repair_added:"Réparation ajoutée",repair_edited:"Réparation modifiée",repair_removed:"Réparation retirée",
  document_attached:"Justificatif associé",document_detached:"Association de justificatif retirée",
  item_trashed:"Objet mis à la corbeille",item_restored:"Objet restauré",
  possession_changed:"Situation du bien modifiée",warranty_metadata:"Informations de garantie ou d’assurance modifiées",
};
const price = (value: unknown) => value === null ? "Non renseigné" : typeof value === "number" && Number.isFinite(value) && value>=0 ? new Intl.NumberFormat("fr-FR",{style:"currency",currency:"EUR"}).format(value) : "À vérifier";
const date = (value: unknown) => value===null?"Non renseignée":isCivilDate(value)?value.split("-").reverse().join("/"):"À vérifier";
function term(value: unknown):string {
  const valid=parseCommercialTerm(value);
  if(valid?.mode==="months")return valid.months+" mois · "+date(valid.startDate);
  if(valid?.mode==="date")return "Du "+date(valid.startDate)+" au "+date(valid.endDate);
  if(valid?.mode==="lifetime")return "À vie déclarée";
  if(valid?.mode==="unknown")return "Durée inconnue";
  if(record(value)&&Object.prototype.hasOwnProperty.call(value,"legacyYears")){
    const years=value["legacyYears"];
    return years===null?"Non renseignée":typeof years==="number"&&Number.isInteger(years)&&years>=1&&years<=100?years+" an(s)":"À vérifier";
  }
  return "À vérifier";
}
function change(value:unknown):JournalChange|null {
  if(!record(value)||typeof value["key"]!=="string")return null;
  const key=value["key"];
  if(keys.has(key)){
    const label=WARRANTY_LABELS[key as "store"|"brand"|"constructor"|"extension"|"repair"];
    // The actual-schema journal deliberately records only the category.
    // Do not invent before/after values when the journal has no such values.
    if(value["changed"]===true&&!Object.prototype.hasOwnProperty.call(value,"before")&&!Object.prototype.hasOwnProperty.call(value,"after"))
      return {key,label:label+" modifiée"};
    return {key,label,before:term(value["before"]),after:term(value["after"])};
  }
  if(!Object.prototype.hasOwnProperty.call(labels,key))return {key:"unknown",label:"Autre modification"};
  const label=labels[key]!;
  if(key==="price")return {key,label,before:price(value["before"]),after:price(value["after"])};
  if(key==="purchase_date"||key==="order_date")return {key,label,before:date(value["before"]),after:date(value["after"])};
  return {key,label};
}
/** A display projection, not an authorization layer. No raw metadata, IDs of
 * documents, references, descriptions, or unknown field values are shown. */
export function projectHistoryPage(rows:unknown, itemId:string, complete:boolean):HistoryPage {
  if(!Array.isArray(rows))throw Error("Invalid history");
  const events:HistoryEvent[]=[];
  const revisions=new Set<number>();
  for(const row of rows){
    if(!record(row)||row["item_id"]!==itemId||typeof row["revision"]!=="number"||
      !Number.isSafeInteger(row["revision"])||row["revision"]<1||revisions.has(row["revision"])||
      typeof row["actor_id"]!=="string"||!row["actor_id"]||
      typeof row["changed_at"]!=="string"||!Number.isFinite(Date.parse(row["changed_at"]))||
      !Array.isArray(row["changes"])||row["changes"].length===0)throw Error("Invalid history row");
    const changes=row["changes"].map(change);
    if(changes.some(c=>c===null))throw Error("Invalid change");
    revisions.add(row["revision"]);
    events.push({revision:row["revision"],actorId:row["actor_id"],changedAt:row["changed_at"],changes:changes.filter((c):c is JournalChange=>c!==null)});
  }
  return {events:events.sort((a,b)=>b.revision-a.revision),complete};
}
