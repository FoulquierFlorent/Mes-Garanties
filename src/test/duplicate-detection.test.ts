import { describe,expect,it,vi } from "vitest";
import { createHash } from "node:crypto";
import { findObjectDuplicates,findIdenticalDocuments,fingerprintOriginal,MAX_LOCAL_FINGERPRINT_BYTES,type DuplicateObject,type DuplicateDocument } from "@/lib/duplicate-detection";
const scope={kind:"household",id:"h1"} as const;
const draft:DuplicateObject={scope,name:"Téléviseur OLED 55",brand:"Exemple",store:"Magasin A",purchaseDate:"2026-10-01",price:"499,90",orderNumber:"FAC-001"};
const existing={...draft,id:"obj1",name:"Televiseur OLED 55",price:499.9};
const signal=()=>new AbortController().signal;
describe("conservative duplicate suggestions",()=>{
  it("finds the same stated product and purchase without claiming identity",()=>{
    const result=findObjectDuplicates(draft,[existing]);
    expect(result).toHaveLength(1);
    expect(result[0]?.strength).toBe("possible");
    expect(result[0]?.reasons).toContain("Même référence d’achat chez le même vendeur");
  });
  it("does not confuse other goods on the same invoice or different shops",()=>{
    expect(findObjectDuplicates(draft,[{...existing,name:"Cafetière"},{...existing,id:"other",store:"Magasin B"}])).toEqual([]);
  });
  it("does not treat a model number as a serial number",()=>{
    const a={...draft,description:"Modèle : X100",purchaseDate:null,price:null,orderNumber:null};
    const b={...existing,description:"Modèle : X100",purchaseDate:null,price:null,orderNumber:null};
    expect(findObjectDuplicates(a,[b])).toEqual([]);
  });
  it("flags an explicit matching serial with corroborating product identity",()=>{
    const a={...draft,description:"Numéro de série : SN-001",price:null,orderNumber:null};
    const b={...existing,description:"Numéro de série : sn-001",price:null,orderNumber:null};
    expect(findObjectDuplicates(a,[b])[0]?.strength).toBe("strong");
  });
  it("keeps units with different stated serials distinct even on the same receipt",()=>{
    expect(findObjectDuplicates({...draft,description:"Numéro de série : SN-001"},[{...existing,description:"Numéro de série : SN-002"}])).toEqual([]);
  });
  it("keeps punctuation and leading zeros meaningful in serial identifiers",()=>{
    const a={...draft,description:"Numéro de série : SN-001"};
    expect(findObjectDuplicates(a,[{...existing,description:"Numéro de série : SN-01"}])).toEqual([]);
  });
  it("does not use ambiguous serial evidence as a strong match",()=>{
    const a={...draft,description:"Numéro de série : SN-001\nNuméro de série : SN-002"};
    expect(findObjectDuplicates(a,[{...existing,description:"Numéro de série : SN-001"}])[0]?.strength).toBe("possible");
  });
  it("does not compare personal files to household or other owners and households",()=>{
    const rows=[{...existing,scope:{kind:"household",id:"h2"} as const},{...existing,id:"p",scope:{kind:"personal",id:"h1"} as const}];
    expect(findObjectDuplicates(draft,rows)).toEqual([]);
    expect(findObjectDuplicates({...draft,scope:{kind:"personal",id:"u1"}},[{...existing,scope:{kind:"personal",id:"u2"}}])).toEqual([]);
  });
  it("never suggests the same record or an ambiguous repeated row",()=>{
    expect(findObjectDuplicates({...draft,id:"obj1"},[existing])).toEqual([]);
    expect(findObjectDuplicates(draft,[existing,existing])).toEqual([]);
  });
  it("does not use missing or invalid values as matching evidence",()=>{
    const a={...draft,price:"",purchaseDate:"bad",orderNumber:""};
    const b={...existing,price:"",purchaseDate:"bad",orderNumber:""};
    expect(findObjectDuplicates(a,[b])).toEqual([]);
  });
});
const doc:DuplicateDocument={id:"new",scope,kind:"original",sha256:"a".repeat(64),byteSize:1024,name:"invoice.pdf"};
describe("exact document fingerprints",()=>{
  it("finds only byte-equivalent originals in the same scope",()=>{
    const rows=[{...doc,id:"same",name:"renamed.pdf"},{...doc,id:"other-scope",scope:{kind:"household",id:"h2"} as const},{...doc,id:"other-bytes",sha256:"b".repeat(64)},{...doc,id:"size",byteSize:1000}];
    expect(findIdenticalDocuments(doc,rows).map(x=>x.id)).toEqual(["same"]);
  });
  it("excludes OCR, invalid hashes, the same id and ambiguous metadata",()=>{
    const sidecar={...doc,id:"ocr",kind:"ocr" as const};
    expect(findIdenticalDocuments(doc,[sidecar,{...doc,id:"mislabel",name:"invoice.pdf.ocr.txt"},{...doc,id:"bad",sha256:"bad"},doc,{...doc,id:"dup"},{...doc,id:"dup"}])).toEqual([]);
    expect(findIdenticalDocuments({...doc,sha256:"bad"},[{...doc,id:"match"}])).toEqual([]);
  });
  it("hashes the original local bytes without a filename dependency",async()=>{
    const digest=async (bytes:ArrayBuffer)=>Uint8Array.from(createHash("sha256").update(new Uint8Array(bytes)).digest()).buffer;
    const a=await fingerprintOriginal(new Blob(["abc"]),signal(),digest);
    const b=await fingerprintOriginal(new File(["abc"],"new.pdf"),signal(),digest);
    expect(a).toEqual({sha256:"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",byteSize:3});
    expect(b).toEqual(a);
  });
  it("does not read empty or oversized files, or aborted operations",async()=>{
    const digest=vi.fn(async()=>new ArrayBuffer(32));
    expect(await fingerprintOriginal(new Blob([]),signal(),digest)).toBeNull();
    expect(await fingerprintOriginal(new Blob([new Uint8Array(MAX_LOCAL_FINGERPRINT_BYTES+1)]),signal(),digest)).toBeNull();
    const c=new AbortController();c.abort();
    await expect(fingerprintOriginal(new Blob(["abc"]),c.signal,digest)).rejects.toThrow();
    expect(digest).not.toHaveBeenCalled();
  });
});
