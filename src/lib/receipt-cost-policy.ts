import type { ScanFields } from "@/lib/scan";
import { resolveReceiptCategory } from "@/lib/item-categories";

const fold = (value:string) => value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
const normalized = (value:string) => fold(value).replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
const civilDate = (value:unknown):value is string =>
  typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

function moneyCents(value:string):number|null{
  const raw=value.replace(/[ \u00a0\u202f]/g,"").replace(",",".");
  if(!/^\d+\.\d{2}$/.test(raw))return null;
  const [whole,fraction]=raw.split(".");
  const cents=Number(whole)*100+Number(fraction);
  return Number.isSafeInteger(cents)&&cents>0&&cents<100_000_000?cents:null;
}
function identifier(value:unknown){
  if(typeof value!=="string")return false;
  const v=value.trim();
  return v.length>=3&&v.length<=60&&/[0-9]/.test(v)&&!civilDate(v)&&
    !/^\d{1,2}\s*(?:h|:)\s*\d{2}(?::\d{2})?$/i.test(v)&&!/^0+$/.test(v);
}

/**
 * Conservative cost gate, not a proof of OCR accuracy. Only a simple,
 * corroborated single-product receipt is sufficient to skip the ordinary
 * remote enrichment. Ambiguous amounts, quantity tables and incomplete PDFs
 * keep the existing fallback. Every extracted field still needs review.
 */
export function sufficientLocalReceipt(fields:ScanFields,text:string,partialPdf:boolean):boolean{
  if(partialPdf||!text.trim()||text.length>100_000)return false;
  const name=normalized(fields.name??"");
  const store=normalized(fields.store??"");
  if(name.length<4||!store||["magasin","supermarche","hypermarche"].includes(store)||
    !resolveReceiptCategory(fields)||!civilDate(fields.purchase_date)||
    !identifier(fields.invoice_number??fields.purchase_order_number??fields.order_number))return false;
  const expected=moneyCents(fields.price??"");
  if(expected===null)return false;
  // Do not assume one unit when a quantity table or a multi-unit expression
  // is present. This intentionally prefers unnecessary fallback over wrong prices.
  if(/\b(?:qte|quantite|quantity|lot de)\b|\b(?:[2-9]|[1-9]\d+)\s*[x×]\s*(?:\d|\p{L})/iu.test(fold(text)))return false;
  let products=0,totals=0;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(!line)continue;
    const amounts=[...line.matchAll(/(?:^|\s)(\d+(?:[ \u00a0\u202f]\d{3})*[,.]\d{2})(?=\s|€|$)/g)];
    if(!amounts.length)continue;
    const n=normalized(line);
    // Ordinary payment/tax metadata does not establish a product price.
    if(/^(?:tva|taxe|carte bancaire|cb|especes|reglement|paiement|sous total|total ht)(?:\s|$)/.test(n))continue;
    if(/^(?:total(?: ttc)?|net a payer|montant a payer|total a payer)(?:\s|$)/.test(n)){
      if(amounts.length!==1||moneyCents(amounts[0]![1]!)!==expected)return false;
      totals++;
      continue;
    }
    const row=line.match(/^(.+?)\s+(\d+(?:[ \u00a0\u202f]\d{3})*[,.]\d{2})\s*(?:€|EUR)?$/i);
    if(amounts.length!==1||!row?.[1]||!row[2]||moneyCents(row[2])!==expected||normalized(row[1])!==name)return false;
    products++;
  }
  return products===1&&totals>=1;
}

export type ReceiptRemoteDecision="disabled"|"local_sufficient"|"requested"|"incomplete";
export function decideReceiptRemote(input:{
  allowed:boolean;requested:boolean;fields:ScanFields;text:string;partialPdf:boolean;
}):ReceiptRemoteDecision{
  if(!input.allowed)return "disabled";
  if(input.requested)return "requested";
  return sufficientLocalReceipt(input.fields,input.text,input.partialPdf)?"local_sufficient":"incomplete";
}
