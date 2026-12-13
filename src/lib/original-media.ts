// Conservative classification of the original bytes, not a full decoder,
// anti-malware scan or proof of contents. Preserve the input unchanged.
export type OriginalMedia="application/pdf"|"image/jpeg"|"image/png"|"image/webp"|"image/heic"|"image/heif";
const ascii=(b:Uint8Array,offset:number,s:string)=>offset+s.length<=b.length&&
  Array.from(s).every((c,i)=>b[offset+i]===c.charCodeAt(0));
const begins=(b:Uint8Array,prefix:number[])=>b.length>=prefix.length&&prefix.every((v,i)=>b[i]===v);
const extension:Record<OriginalMedia,RegExp>={
  "application/pdf":/\.pdf$/i,
  "image/jpeg":/\.jpe?g$/i,
  "image/png":/\.png$/i,
  "image/webp":/\.webp$/i,
  "image/heic":/\.heic$/i,
  "image/heif":/\.heif$/i
};
// Conservative still-HEVC container check. Reject generic ISO-BMFF video,
// AVIF, image sequences, unsupported size encodings, truncated top-level
// boxes and missing metadata/data. This does NOT decode HEVC or validate
// all internal boxes. Rendering and OCR must be tested separately.
function stillHevc(bytes:Uint8Array,view:DataView):boolean{
  if(bytes.length<36||!ascii(bytes,4,"ftyp"))return false;
  const size=view.getUint32(0);
  if(size<20||size>4096||size>bytes.length||(size-16)%4!==0)return false;
  const brand=(offset:number)=>String.fromCharCode(...bytes.subarray(offset,offset+4));
  const major=brand(8);
  const brands=[major];
  for(let offset=16;offset<size;offset+=4)brands.push(brand(offset));
  if(!["heic","heix","mif1"].includes(major)||!brands.some(b=>["heic","heix"].includes(b))||
    brands.some(b=>["avif","avis","msf1","hevc","hevx","heim","heis","hevm","hevs","mp41","mp42","isom","iso2","qt  "].includes(b)))return false;
  let offset=size,meta=false,mdat=false,boxes=0;
  while(offset<bytes.length){
    if(++boxes>1024||offset+8>bytes.length)return false;
    const length=view.getUint32(offset);
    if(length<8||offset+length>bytes.length)return false;
    const type=brand(offset+4);
    if(type==="moov"||type==="moof"||type==="ftyp")return false;
    if(type==="meta"){if(meta||length<12)return false;meta=true;}
    if(type==="mdat"){if(length<=8)return false;mdat=true;}
    offset+=length;
  }
  return offset===bytes.length&&meta&&mdat;
}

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
  else if(/\.(?:heic|heif)$/i.test(name)&&stillHevc(bytes,view))
    media=/\.heic$/i.test(name)?"image/heic":"image/heif";
  if(!media||!extension[media].test(name))return null;
  const declared=declaredType?.toLowerCase();
  const heifAlias=(media==="image/heic"||media==="image/heif")&&(declared==="image/heic"||declared==="image/heif");
  if(declared&&declared!=="application/octet-stream"&&declared!==media&&!heifAlias)return null;
  return media;
}
