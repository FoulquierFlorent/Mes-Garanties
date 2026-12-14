import type { Json } from "@/integrations/supabase/types";
import type { WarrantyLetterType } from "@/lib/letter";
import { isCivilDate } from "@/lib/commercial-warranty";
const warrantyTypes=new Set<unknown>(["base","store","brand","constructor","extension","repair"]);
const returnStatuses=new Set(["none","preparing","sent","repair","replaced","refunded","refused"]);

export function savedReplacementLetter(value: Json | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (typeof value['text'] !== "string" || !value['text'].trim()) return null;
  return {
    text: value['text'],
    senderName: typeof value['senderName'] === "string" ? value['senderName'] : "",
    senderAddress: typeof value['senderAddress'] === "string" ? value['senderAddress'] : "",
    problem: value['problem'] === "casse" || value['problem'] === "hs" ? value['problem'] : "panne" as const,
    details: typeof value['details'] === "string" ? value['details'] : "",
    warrantyType: (warrantyTypes.has(value["warrantyType"])?value["warrantyType"]:"base") as WarrantyLetterType,
  };
}

export function canShowReturnTracking(letter: Json | undefined, sentDate: string | null | undefined) {
  return savedReplacementLetter(letter) !== null && isCivilDate(sentDate);
}

/** An existing SAV status is not proof of a disposal, new legal term or
 * full refund. Validate only the recorded status and actual dispatch date. */
export function returnInputError(value:{return_status:string;return_sent_date:string|null},today:string):string|null{
  if(!returnStatuses.has(value.return_status))return "Vérifiez le statut du retour.";
  if(value.return_sent_date!==null&&value.return_sent_date!==""&&
    (!isCivilDate(value.return_sent_date)||!isCivilDate(today)||value.return_sent_date>today))
    return "Vérifiez la date du renvoi effectué.";
  return null;
}
