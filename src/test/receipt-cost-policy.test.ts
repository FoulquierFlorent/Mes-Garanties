import { describe,expect,it } from "vitest";
import { decideReceiptRemote,sufficientLocalReceipt } from "@/lib/receipt-cost-policy";
import type { ScanFields } from "@/lib/scan";

const fields:ScanFields={name:"Aspirateur",store:"Darty",purchase_date:"2026-12-01",order_number:"FAC-123",price:"99.00",category:"Électroménager"};
const text="Darty\nDate d'achat : 01/12/2026\nFacture FAC-123\nAspirateur 99,00\nTotal TTC 99,00";
describe("conservative local receipt cost gate",()=>{
  it("recognizes corroborated local fields without requiring optional brand, model or serial number",()=>{
    expect(sufficientLocalReceipt(fields,text,false)).toBe(true);
    expect(sufficientLocalReceipt({...fields,price:"99,00"},text,false)).toBe(true);
  });
  it("does not require exact typography for the same product",()=>{
    expect(sufficientLocalReceipt({...fields,name:"ASPIRATEUR"},text,false)).toBe(true);
  });
  it("preserves fallback when essential metadata or category is missing",()=>{
    for(const f of [{...fields,store:undefined},{...fields,name:undefined},{...fields,order_number:undefined},{...fields,purchase_date:"2026-02-31"},{...fields,name:"Produit",category:undefined},{...fields,price:undefined}]){
      expect(sufficientLocalReceipt(f,text,false)).toBe(false);
    }
  });
  it("rejects partial, empty and oversized text",()=>{
    expect(sufficientLocalReceipt(fields,text,true)).toBe(false);
    expect(sufficientLocalReceipt(fields,"",false)).toBe(false);
    expect(sufficientLocalReceipt(fields,text+" ".repeat(100_001),false)).toBe(false);
  });
  it("does not infer item price from an inconsistent or missing total",()=>{
    expect(sufficientLocalReceipt(fields,text.replace("Total TTC 99,00","Total TTC 129,00"),false)).toBe(false);
    expect(sufficientLocalReceipt(fields,text.replace("Total TTC 99,00",""),false)).toBe(false);
    expect(sufficientLocalReceipt(fields,text.replace("Aspirateur 99,00","Aspirateur 95,00"),false)).toBe(false);
  });
  it("retains fallback for other priced lines, repeated units and quantity tables",()=>{
    for(const extra of ["\nBouilloire 29,00","\nAspirateur 99,00","\nQuantité PU TTC","\n2 x Aspirateur"]){
      expect(sufficientLocalReceipt(fields,text+extra,false)).toBe(false);
    }
  });
  it("rejects generic store names and non-identifying dates or times as invoice numbers",()=>{
    expect(sufficientLocalReceipt({...fields,store:"Magasin"},text,false)).toBe(false);
    expect(sufficientLocalReceipt({...fields,order_number:"12:34"},text,false)).toBe(false);
    expect(sufficientLocalReceipt({...fields,order_number:"2026-12-01"},text,false)).toBe(false);
  });
  it("never overrides access/consent gates, even when deeper analysis is requested",()=>{
    expect(decideReceiptRemote({allowed:false,requested:true,fields,text,partialPdf:false})).toBe("disabled");
    expect(decideReceiptRemote({allowed:true,requested:true,fields,text,partialPdf:false})).toBe("requested");
    expect(decideReceiptRemote({allowed:true,requested:false,fields,text,partialPdf:false})).toBe("local_sufficient");
    expect(decideReceiptRemote({allowed:true,requested:false,fields,text,partialPdf:true})).toBe("incomplete");
  });
});
