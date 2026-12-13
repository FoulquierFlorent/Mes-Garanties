// Synthetic ISO-BMFF top-level container for storage/classification tests.
// Not a decodable HEIC photograph; never use it to assert preview/OCR.
export function syntheticHevcContainer(major="heic",compatible=["mif1","heic"]){
  const box=(type:string,payload:Uint8Array)=>{
    const bytes=new Uint8Array(8+payload.length);
    new DataView(bytes.buffer).setUint32(0,bytes.length);
    bytes.set(new TextEncoder().encode(type),4);bytes.set(payload,8);
    return bytes;
  };
  const enc=new TextEncoder();
  const brands=new Uint8Array(8+compatible.length*4);
  brands.set(enc.encode(major),0);
  compatible.forEach((value,i)=>brands.set(enc.encode(value),8+i*4));
  const parts=[box("ftyp",brands),box("meta",new Uint8Array([0,0,0,0])),box("mdat",new Uint8Array([1,2,3,4]))];
  const result=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));
  let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length;}
  return result;
}
