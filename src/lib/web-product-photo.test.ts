import { describe,expect,it } from "vitest";
import { manufacturerPhoto, readWebPhotoCandidates, trustedPhotoDownloadUrl, webPhotoRequest } from "./web-product-photo";
const sample={type:"image_result",caption:"Marque Exemple X100",image_url:"https://cdn.example.com/x100.jpg",thumbnail_url:"https://cdn.example.com/x100-thumb.jpg",source_website_url:"https://example.com/products/x100"};
const response=(results:unknown[])=>({output:[{type:"web_search_call",status:"completed",results}]});
describe("web product photo pilot",()=>{
  it("uses one documented image-search tool call and sends only the validated product identity",()=>{
    const request=webPhotoRequest("Marque Exemple","X100");
    expect(request.store).toBe(false);
    expect(request.max_tool_calls).toBe(1);
    expect(request.include).toEqual(["web_search_call.results"]);
    expect(request.tools[0]?.search_content_types).toContain("image");
    expect(request.input[1]?.content).toBe(JSON.stringify({brand:"Marque Exemple",model:"X100"}));
    expect(()=>webPhotoRequest("person@example.com","X100")).toThrow();
  });
  it("uses actual tool results and deduplicates URLs",()=>{
    expect(readWebPhotoCandidates(response([sample,sample]),"Marque Exemple","X100")).toEqual([{imageUrl:sample.image_url,thumbnailUrl:sample.thumbnail_url,sourceUrl:sample.source_website_url,caption:sample.caption}]);
    expect(readWebPhotoCandidates({output:[{type:"message",content:JSON.stringify(sample)}]},"Marque Exemple","X100")).toEqual([]);
  });
  it("rejects mismatched models, insecure URLs, and missing source pages",()=>{
    expect(readWebPhotoCandidates(response([{...sample,caption:"Marque Exemple X1000"},{...sample,image_url:"http://example.com/a.jpg"},{...sample,image_url:"https://127.0.0.1/a.jpg"},{...sample,source_website_url:""},{...sample,image_url:"https://user:pass@example.com/a.jpg"}]),"Marque Exemple","X100")).toEqual([]);
  });
});
describe("photograph of the model from the reported receipt",()=>{
  it("uses the manufacturer's HA32 photo without guessing nearby variants",()=>{
    const candidate=manufacturerPhoto("Kumho","SOLUS 4S HA32");
    expect(candidate?.sourceUrl).toBe("https://kumhotireusa.com/press-room/2730");
    expect(trustedPhotoDownloadUrl(candidate?.imageUrl)).toBe(candidate?.imageUrl);
    expect(manufacturerPhoto("Kumho","SOLUS 4S HA32 SUV")).toBeUndefined();
    expect(trustedPhotoDownloadUrl("https://kumhotireusa.com/redirect?url=https://example.com")).toBeUndefined();
    expect(trustedPhotoDownloadUrl("https://example.com/any-image.jpg")).toBeUndefined();
  });

  it("retains a real image without a caption when its source identifies the exact product",()=>{
    const candidate={...sample,caption:undefined,source_website_url:"https://example.com/marque-exemple-x100"};
    const stats={received:0,invalidUrls:0,mismatchedIdentity:0,duplicates:0};
    expect(readWebPhotoCandidates(response([candidate,{...candidate,image_url:undefined}]),"Marque Exemple","X100",stats)).toHaveLength(1);
    expect(stats).toEqual({received:2,invalidUrls:1,mismatchedIdentity:0,duplicates:0});
  });
});
