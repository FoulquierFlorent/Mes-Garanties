// @vitest-environment node
import {describe,expect,it} from "vitest";
import {classifyOriginal,ORIGINAL_MAX_BYTES} from "@/lib/original-media";
import {syntheticHevcContainer} from "../../experiments/document-storage-v2/synthetic-hevc.ts";
const pdf=new TextEncoder().encode("%PDF-1.7\nsynthetic");
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=","base64"));
const jpg=Uint8Array.from([255,216,255,224,0,10,74,70,73,70,0,1,1,255,217]);
const webp=Uint8Array.from([82,73,70,70,12,0,0,0,87,69,66,80,86,80,56,76,0,0,0,0]);
describe("original media classification",()=>{
  it("recognizes PDF, JPEG, PNG and WebP headers with compatible names",()=>{
    expect(classifyOriginal("a.PDF",pdf)).toBe("application/pdf");
    expect(classifyOriginal("a.jpeg",jpg)).toBe("image/jpeg");
    expect(classifyOriginal("a.png",png)).toBe("image/png");
    expect(classifyOriginal("a.webp",webp)).toBe("image/webp");
  });
  it("accepts only a supported still HEVC container with a compatible extension",()=>{
    const heic=syntheticHevcContainer();
    expect(classifyOriginal("photo.HEIC",heic,"image/heic")).toBe("image/heic");
    expect(classifyOriginal("photo.heif",heic,"image/heic")).toBe("image/heif");
    expect(classifyOriginal("photo.heic",syntheticHevcContainer("mif1",["heic"]),"")).toBe("image/heic");
    expect(classifyOriginal("photo.jpg",heic)).toBeNull();
    expect(classifyOriginal("photo.heic",heic,"image/png")).toBeNull();
  });
  it("rejects AVIF, HEVC sequences, generic HEIF and truncated boxes",()=>{
    for(const bytes of [
      syntheticHevcContainer("avif",["mif1","heic"]),
      syntheticHevcContainer("hevc",["heic"]),
      syntheticHevcContainer("mif1",["mif1"]),
      syntheticHevcContainer("heic",["msf1","heic"]),
      syntheticHevcContainer().slice(0,-1),
      syntheticHevcContainer().slice(0,24)
    ])expect(classifyOriginal("a.heic",bytes)).toBeNull();
  });
  it("allows absent/generic MIME but not a conflicting claim",()=>{
    expect(classifyOriginal("a.png",png,"")).toBe("image/png");
    expect(classifyOriginal("a.png",png,"application/octet-stream")).toBe("image/png");
    expect(classifyOriginal("a.png",png,"image/jpeg")).toBeNull();
    expect(classifyOriginal("a.pdf",png)).toBeNull();
  });
  it("rejects unsafe names, sidecars, and unsupported formats",()=>{
    for(const name of ["../a.png","a\\b.png","a\u0000.png","a.png.ocr.txt","a.heic","a.svg"]){
      expect(classifyOriginal(name,png)).toBeNull();
    }
  });
  it("rejects truncated headers, inconsistent RIFF length, and oversize inputs",()=>{
    expect(classifyOriginal("a.png",png.slice(0,20))).toBeNull();
    expect(classifyOriginal("a.jpg",jpg.slice(0,-1))).toBeNull();
    const invalid=webp.slice();invalid[4]=13;
    expect(classifyOriginal("a.webp",invalid)).toBeNull();
    expect(classifyOriginal("a.pdf",new Uint8Array(ORIGINAL_MAX_BYTES+1))).toBeNull();
  });
});
