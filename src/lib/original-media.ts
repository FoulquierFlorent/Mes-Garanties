// Conservative classification of the original bytes, not a full decoder,
// anti-malware scan or proof of contents. Preserve the input unchanged.
export type OriginalMedia="application/pdf"|"image/jpeg"|"image/png"|"image/webp";
const ascii=(b:Uint8Array,offset:number,s:string)=>offset+s.length<=b.length&&
  Array.from(s).every((c,i)=>b[offset+i]===c.charCodeAt(0));
const begins=(b:Uint8Array,prefix:number[])=>b.length>=prefix.length&&prefix.every((v,i)=>b[i]===v);
const extension:Record<OriginalMedia,RegExp>={
  "application/pdf":/\.pdf$/i,
  "image/jpeg":/\.jpe?g$/i,
  "image/png":/\.png$/i,
  "image/webp":/\.webp$/i
};
export const ORIGINAL_MAX_BYTES=8*1024*1024;
export function classifyOriginal(name:string,bytes:Uint8Array,declaredType?:string):OriginalMedia|null{
  if(typeof name!=="string"||!name.trim()||name.length>255||/[\\/\x00-\x1f\x7f]/.test(name)||
    !(bytes instanceof Uint8Array)||bytes.length<12||bytes.length>ORIGINAL_MAX_BYTES)return null;
  let media:OriginalMedia|null=null;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(ascii(bytes,0,"%PDF-"))media="application/pdf";
  else if(bytes.length>=4&&begins(bytes,[0xff,0xd8,0xff])&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9)
    media="image/jpeg";
  else if(bytes.length>=33&&begins(bytes,[137,80,78,71,13,10,26,10])&&view.getUint32(8)===13&&ascii(bytes,12,"IHDR")&&view.getUint32(16)>0&&view.getUint32(20)>0)
    media="image/png";
  else if(bytes.length>=20&&ascii(bytes,0,"RIFF")&&ascii(bytes,8,"WEBP")&&
    view.getUint32(4,true)===bytes.length-8&&["VP8 ","VP8L","VP8X"].some(s=>ascii(bytes,12,s)))
    media="image/webp";
  if(!media||!extension[media].test(name))return null;
  if(declaredType&&declaredType!=="application/octet-stream"&&declaredType.toLowerCase()!==media)return null;
  return media;
}
