// @vitest-environment node
import { describe,it,expect } from "vitest";
import { receiptPageLines } from "./receipt-pdf-layout";
import { parseReceipt } from "./scan";
import { PDFDocument,StandardFonts } from "pdf-lib";

describe("Local PDF layout reconstruction",()=>{
  it("joins separately positioned labels and values in reading order",()=>{
    const item=(str:string,x:number,y:number,width:number)=>({str,transform:[10,0,0,10,x,y],width,height:10});
    expect(receiptPageLines([
      item("CMD12345",140,70,50),item("Date d'achat :",10,90,70),
      item("15/11/2026",140,90,55),item("Commande :",10,70,62)
    ])).toBe("Date d'achat : 15/11/2026\nCommande : CMD12345");
  });
  it("reads a generated PDF with out-of-order text cells, then extracts the required receipt fields",async()=>{
    const pdf=await PDFDocument.create();
    const page=pdf.addPage([600,800]);
    const font=await pdf.embedFont(StandardFonts.Helvetica);
    const draw=(text:string,x:number,y:number)=>page.drawText(text,{x,y,size:12,font});
    draw("FA123456",240,680);
    draw("Date d'achat :",30,650);
    draw("Aspirateur Dyson V15",30,600);
    draw("15/11/2026",240,650);
    draw("Facture :",30,680);
    draw("Darty",30,740);
    draw("Total TTC : 399,00",30,550);
    const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task=pdfjs.getDocument({data:await pdf.save(),isEvalSupported:false,useSystemFonts:true});
    try {
      const doc=await task.promise;
      const p=await doc.getPage(1);
      const content=await p.getTextContent();
      const text=receiptPageLines(content.items.filter(i=>"str" in i));
      expect(parseReceipt(text)).toMatchObject({name:"Aspirateur Dyson V15",invoice_number:"FA123456",purchase_date:"2026-11-15",store:"Darty",price:"399.00"});
    } finally {await task.destroy();}
  });
});
