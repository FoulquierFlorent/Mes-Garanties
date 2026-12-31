import { describe, expect, it } from "vitest";
import { isbnCoverUrl, validProductBarcode, readProductPhotoMatch, productModelQuery, readModelPhotoMatch } from "./product-photo";

describe("ISBN photo lookup", () => {
  it("uses a validated ISBN-13", () => {
    expect(isbnCoverUrl("978-0-306-40615-7")).toBe("https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg?default=false");
  });
  it("uses a validated ISBN-10", () => {
    expect(isbnCoverUrl("0-306-40615-2")).toContain("/0306406152-L.jpg");
  });
  it.each(["9780306406158", "0306406153", "ABC123", "https://example.com/image.jpg", "1234567890123", ""])("rejects invalid identifier %s", value => {
    expect(isbnCoverUrl(value)).toBeUndefined();
  });
});

describe("Exact product barcode photo lookup", () => {
  it.each(["4006381333931", "036000291452", "96385074"])("accepts valid barcode %s", code => {
    expect(validProductBarcode(code)).toBe(code);
  });
  it.each(["4006381333932", "00000000", "CMD-20261201", "4006381333931-1", ""])("rejects invalid barcode %s", code => {
    expect(validProductBarcode(code)).toBeUndefined();
  });
  const barcode = "4006381333931";
  const sample = {status:1,product:{code:barcode,product_name:"Produit test",brands:"Marque test",image_front_url:"https://images.openfoodfacts.org/images/products/400/638/133/3931/front_fr.1.400.jpg"}};
  it("accepts exact product identity and known image host", () => {
    expect(readProductPhotoMatch(sample,barcode)?.name).toBe("Produit test");
  });
  it("rejects a different product code", () => {
    expect(readProductPhotoMatch(sample,"036000291452")).toBeUndefined();
  });
  it("rejects an arbitrary image origin", () => {
    expect(readProductPhotoMatch({...sample,product:{...sample.product,image_front_url:"https://example.com/image.jpg"}},barcode)).toBeUndefined();
  });
  it("does not invent a missing product", () => {
    expect(readProductPhotoMatch({status:0},barcode)).toBeUndefined();
  });
});

describe("Model photo matching",()=>{
  const product={code:"4006381333931",product_name:"Marque X100",brands:"Marque",image_front_url:"https://images.openfoodfacts.org/images/products/400/638/133/3931/front_fr.1.400.jpg"};
  it("allows explicit brand and model",()=>expect(productModelQuery("Marque","X100")?.query).toBe("Marque X100"));
  it("rejects personal email and imprecise model",()=>{
    expect(productModelQuery("user@example.com","X100")).toBeUndefined();
    expect(productModelQuery("Marque","Aspirateur")).toBeUndefined();
  });
  it("accepts a single exact catalog product",()=>expect(readModelPhotoMatch({products:[product]},"Marque","X100")?.name).toBe("Marque X100"));
  it("rejects a close variant",()=>expect(readModelPhotoMatch({products:[{...product,product_name:"Marque X100 Pro"}]},"Marque","X100")).toBeUndefined());
  it("rejects ambiguous products",()=>expect(readModelPhotoMatch({products:[product,{...product,code:"036000291452"}]},"Marque","X100")).toBeUndefined());
  it("rejects incorrect brands",()=>expect(readModelPhotoMatch({products:[{...product,brands:"Autre"}]},"Marque","X100")).toBeUndefined());
});

import { scanPhotoIdentity, verifiedModelPhoto } from "./product-photo";
import { parseReceipt, parseReceiptItems } from "./scan";

describe("product identity from a scanned receipt", () => {
  it.each(["B0DQWFPGX9","BODQWFPGX9"])("resolves verified ASIN %s locally", asin => {
    const fields = parseReceipt("Amazon.fr\nBraun Tondeuse Homme\nASIN : "+asin+"\nTotal 32,99 €");
    const result = scanPhotoIdentity(fields);
    expect(result).toEqual({brand:"Braun",model:"AIO3565",reference:""});
    expect(verifiedModelPhoto(result.brand,result.model)?.sourceUrl).toContain("braun.com/");
  });
  it("uses a single model-like reference or title token", () => {
    expect(scanPhotoIdentity({brand:"Sony",product_reference:"WH-1000XM5"}).model).toBe("WH-1000XM5");
    expect(scanPhotoIdentity({brand:"Sony",name:"Casque Sony WH-1000XM5"}).model).toBe("WH-1000XM5");
    expect(scanPhotoIdentity({brand:"Sony",name:"Casque WH-1000XM5 WH-1000XM4"}).model).toBe("");
  });
  it("does not guess nearby models or other brands",()=>{
    expect(scanPhotoIdentity({brand:"Braun",product_reference:"B0DQWFPGX8"}).model).toBe("");
    expect(scanPhotoIdentity({brand:"Sony",product_reference:"B0DQWFPGX9"}).model).toBe("");
    expect(verifiedModelPhoto("Braun","AIO3565 Pro")).toBeUndefined();
    expect(scanPhotoIdentity({brand:"Braun",product_reference:"B0DQWFPGX9",name:"Braun AIO1234"}).model).toBe("");
  });
  it("excludes private identifiers and invalid references",()=>{
    for(const ref of ["CMD-1234","user@example.org","0000000000","123-4567890-1234567","4006381333932"]) {
      expect(scanPhotoIdentity({brand:"Braun",product_reference:ref})).toMatchObject({reference:"",model:""});
    }
    expect(scanPhotoIdentity({brand:"Braun",serial_number:"XY-5501",product_reference:"XY5501"}).model).toBe("");
    expect(scanPhotoIdentity({order_number:"4006381333931",product_reference:"4006381333931"}).reference).toBe("");
  });
  it("keeps codes separate on a multi-item ticket",()=>{
    const rows = parseReceiptItems("DARTY\n4006381333931 Casque Sony 39,99 €\n036000291452 Bouilloire Senya 29,99 €\nTOTAL 69,98 €");
    expect(rows.map(r=>r.product_reference)).toEqual(["4006381333931","036000291452"]);
  });
});
