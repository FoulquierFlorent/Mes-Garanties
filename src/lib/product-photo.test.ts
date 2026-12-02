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
