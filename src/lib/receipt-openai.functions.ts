import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canUseOpenAiReceipt, openAiReceiptRequest, readOpenAiReceiptResponse } from "./receipt-openai";
import type { ScanFields } from "./scan";

async function permitted(supabase: {auth:{getUser:()=>Promise<{data:{user:{email?:string;email_confirmed_at?:string}|null};error:unknown}>}}) {
  // A verified, specifically allowlisted staging account only. Never enable on production.
  if (process.env['MG_STAGING_OPENAI_ENABLED']!=="true" || !process.env['OPENAI_API_KEY']) return false;
  const {data,error}=await supabase.auth.getUser();
  return !error && canUseOpenAiReceipt(process.env,data.user?.email,!!data.user?.email_confirmed_at);
}

export const getOpenAiReceiptAvailability=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context})=>({enabled:await permitted(context.supabase)}));

export const analyzeReceiptWithOpenAi=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((d:{dataUrl:string;consent:boolean})=>{
    if(d?.consent!==true || typeof d.dataUrl!=="string" || d.dataUrl.length>8_000_000 ||
      !/^data:(?:application\/pdf|image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/]+={0,2}$/.test(d.dataUrl))throw new Error("Document non pris en charge ou consentement manquant");
    return {dataUrl:d.dataUrl};
  })
  .handler(async ({context,data}):Promise<{items:ScanFields[];error:string|null}>=>{
    if(!await permitted(context.supabase))return {items:[],error:"Analyse OpenAI indisponible pour ce compte."};
    try{
      const response=await fetch("https://api.openai.com/v1/responses",{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(90_000),
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env['OPENAI_API_KEY']},
        body:JSON.stringify(openAiReceiptRequest(data.dataUrl))
      });
      if(!response.ok){
        console.warn("OpenAI receipt status",response.status);
        return {items:[],error:response.status===429?"Quota OpenAI atteint ou crédit insuffisant.":response.status===401?"Clé OpenAI non valide.":"Analyse OpenAI indisponible. Lecture locale possible."};
      }
      const raw=await response.json();
      const items=readOpenAiReceiptResponse(raw);
      return {items,error:items.length?null:"Aucun article identifiable avec certitude."};
    }catch{return {items:[],error:"Analyse OpenAI interrompue. Lecture locale possible."};}
  });
