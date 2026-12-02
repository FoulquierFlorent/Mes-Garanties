import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validProductBarcode, readProductPhotoMatch } from "@/lib/product-photo";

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
