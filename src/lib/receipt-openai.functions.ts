import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canUseOpenAiReceipt, openAiReceiptRequest, inspectOpenAiReceiptResponse, receiptTokenUsage, validateReceiptInputs } from "./receipt-openai";
import type { ScanFields } from "./scan";
import { hasReceiptAiConsent } from "./receipt-ai-consent.server";

async function availability(supabase: {auth:{getUser:(jwt?:string)=>Promise<{data:{user:{email?:string;email_confirmed_at?:string}|null};error:unknown}>}}) {
  const env=process.env;
  if(env['SUPABASE_URL']?.replace(/\/+$/,"")!=="https://suavbysbjsrfjwwolrnt.supabase.co")return {enabled:false,reason:"environment"};
  if(env['MG_STAGING_OPENAI_ENABLED']!=="true" || !env['OPENAI_API_KEY'] || !env['MG_OPENAI_TEST_EMAIL'])return {enabled:false,reason:"configuration"};
  // Explicitly pass the authenticated request JWT: this server client has no persisted session.
  const jwt=getRequest()?.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!jwt)return {enabled:false,reason:"session"};
  const {data,error}=await supabase.auth.getUser(jwt);
  if(error||!data.user)return {enabled:false,reason:"session"};
  if(!data.user.email_confirmed_at)return {enabled:false,reason:"verification"};
  if(!canUseOpenAiReceipt(env,data.user.email,true))return {enabled:false,reason:"account"};
  return {enabled:true,reason:"ready"};
}

export const getOpenAiReceiptAvailability=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context})=>({enabled:(await availability(context.supabase)).enabled}));

export const analyzeReceiptWithOpenAi=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((d:{dataUrl?:string;dataUrls?:string[]})=>{
    const dataUrls=validateReceiptInputs(d.dataUrls ?? d.dataUrl);
    if(!dataUrls)throw new Error("Sélectionnez un PDF ou 1 à 5 images du même justificatif, 8 Mo maximum après encodage.");
    return {dataUrls};
  })
  .handler(async ({context,data}):Promise<{items:ScanFields[];error:string|null;warning?:string}>=>{
    if(!(await availability(context.supabase)).enabled)return {items:[],error:"Analyse intelligente indisponible."};
    if (!await hasReceiptAiConsent(context.userId)) return { items: [], error: "Autorisation d’analyse nécessaire." };
    const started=Date.now();
    let stage:"request"|"network"|"response"="request";
    try{
      const timeout=AbortSignal.timeout(90_000);
      const body=JSON.stringify(openAiReceiptRequest(data.dataUrls));
      stage="network";
      const response=await fetch("https://api.openai.com/v1/responses",{
        method:"POST",redirect:"error",signal:timeout,
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env['OPENAI_API_KEY']},
        body
      });
      stage="response";
      const elapsed=Date.now()-started;
      // Never log headers, document contents, customer details or provider error bodies.
      console.info("OpenAI receipt HTTP",response.status,"elapsed_ms",elapsed);
      if(!response.ok){
        return {items:[],error:"Analyse intelligente indisponible."};
      }
      const raw=await response.json();
      const result=inspectOpenAiReceiptResponse(raw);
      const usage=receiptTokenUsage(raw);
      if(usage)console.info("OpenAI receipt token usage",usage.input,usage.output,usage.cached);
      console.info("OpenAI receipt result",result.reason,"item_count",result.items.length);
      return {
        items:result.items,
        error:result.items.length ? null : "Aucun article identifiable.",
        ...(result.warning ? {warning:result.warning} : {}),
      };
    }catch(error){
      const seconds=Math.round((Date.now()-started)/1000);
      const errorName=error instanceof Error?error.name:"Unknown";
      const safeName=["AbortError","TimeoutError","TypeError","SyntaxError","RangeError"].includes(errorName)?errorName:"Other";
      console.warn("OpenAI receipt failure",stage,safeName,"elapsed_s",seconds);
      return {items:[],error:"Analyse intelligente indisponible."};
    }
  });
