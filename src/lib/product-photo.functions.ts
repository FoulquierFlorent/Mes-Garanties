import { createServerFn } from "@tanstack/react-start";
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
