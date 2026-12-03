import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { canUseOpenAiReceipt, receiptTokenUsage } from "./receipt-openai";
import { webPhotoRequest, readWebPhotoCandidates, type WebPhotoCandidate } from "./web-product-photo";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validProductBarcode, readProductPhotoMatch, productModelQuery, readModelPhotoMatch } from "@/lib/product-photo";

export const lookupProductPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { barcode: string }) => {
    const barcode = typeof data?.barcode === "string" ? validProductBarcode(data.barcode) : undefined;
    if (!barcode) throw new Error("Code-barres invalide");
    return { barcode };
  })
  .handler(async ({ data }) => {
    try {
      const response = await fetch("https://world.openproductsfacts.org/api/v2/product/" + data.barcode + ".json?fields=code,product_name,brands,image_front_url", {
        headers: { "User-Agent": "MesGaranties/1.0 (https://mesgaranties.com/aide)", Accept: "application/json" },
        signal: AbortSignal.timeout(8000), redirect: "error",
      });
      if (!response.ok) return null;
      return readProductPhotoMatch(await response.json(), data.barcode) ?? null;
    } catch { return null; }
  });

export const lookupModelPhoto = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((data:{brand:string;model:string}) => {
    const query = typeof data?.brand === "string" && typeof data?.model === "string" ? productModelQuery(data.brand,data.model) : undefined;
    if (!query) throw new Error("Marque et modèle précis requis");
    return query;
  })
  .handler(async ({data}) => {
    try {
      const params = new URLSearchParams({search_terms:data.query,search_simple:"1",action:"process",json:"1",page_size:"20",fields:"code,product_name,brands,image_front_url"});
      const response = await fetch("https://world.openproductsfacts.org/cgi/search.pl?" + params, {
        headers:{"User-Agent":"MesGaranties/1.0 (https://mesgaranties.com/aide)",Accept:"application/json"},
        signal:AbortSignal.timeout(8000),redirect:"error",
      });
      if (!response.ok) return null;
      return readModelPhotoMatch(await response.json(),data.brand,data.model) ?? null;
    } catch {return null;}
  });

/** Separately enabled pilot; receipt scanning alone never authorizes paid image searches. */
async function webPhotoAvailable(supabase:{auth:{getUser:(jwt?:string)=>Promise<{data:{user:{email?:string;email_confirmed_at?:string}|null};error:unknown}>}}) {
  const env=process.env;
  if(env["MG_STAGING_WEB_PHOTO_ENABLED"]!=="true"||env["SUPABASE_URL"]?.replace(/\/+$/,"")!=="https://suavbysbjsrfjwwolrnt.supabase.co")return false;
  const jwt=getRequest()?.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!jwt)return false;
  const {data,error}=await supabase.auth.getUser(jwt);
  return !error&&!!data.user&&canUseOpenAiReceipt(env,data.user.email,!!data.user.email_confirmed_at);
}
export const getWebPhotoAvailability=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context})=>({enabled:await webPhotoAvailable(context.supabase)}));

// Pilot-only isolate cache and pacing, not a global spending cap. Never log the query or URLs.
const recent=new Map<string,{expires:number;result:Promise<WebPhotoCandidate[]>}>();
let recentStarts:number[]=[];
export const lookupWebProductPhoto=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((d:{brand:string;model:string})=>{
    const identity=typeof d?.brand==="string"&&typeof d?.model==="string"?productModelQuery(d.brand,d.model):undefined;
    if(!identity)throw new Error("Marque et modèle précis requis");
    return identity;
  })
  .handler(async({context,data}):Promise<{enabled:boolean;candidates:WebPhotoCandidate[];limited?:boolean}>=>{
    if(!(await webPhotoAvailable(context.supabase)))return {enabled:false,candidates:[]};
    const now=Date.now();
    const key=data.query.toLowerCase();
    for(const [k,v] of recent)if(v.expires<=now)recent.delete(k);
    const previous=recent.get(key);
    if(previous)return {enabled:true,candidates:await previous.result};
    recentStarts=recentStarts.filter(t=>now-t<3600000);
    if(recentStarts.length>=5||recent.size>=30)return {enabled:true,candidates:[],limited:true};
    recentStarts.push(now);
    const result=(async()=>{
      try{
        const response=await fetch("https://api.openai.com/v1/responses",{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env["OPENAI_API_KEY"]},
          body:JSON.stringify(webPhotoRequest(data.brand,data.model)),
        });
        console.info("Web product photo HTTP",response.status);
        if(!response.ok)return [];
        const raw=await response.json();
        const usage=receiptTokenUsage(raw);
        if(usage)console.info("Web product photo tokens",usage.input,usage.output,usage.cached);
        const candidates=readWebPhotoCandidates(raw,data.brand,data.model);
        console.info("Web product photo candidates",candidates.length);
        return candidates;
      }catch{console.warn("Web product photo unavailable");return [];}
    })();
    recent.set(key,{expires:now+3600000,result});
    return {enabled:true,candidates:await result};
  });
