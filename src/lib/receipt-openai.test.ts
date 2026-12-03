import { describe,it,expect } from "vitest";
import { canUseOpenAiReceipt, openAiReceiptRequest, readOpenAiReceiptResponse, inspectOpenAiReceiptResponse, receiptTokenUsage, validateReceiptInputs } from "./receipt-openai";

const env={SUPABASE_URL:"https://suavbysbjsrfjwwolrnt.supabase.co",MG_STAGING_OPENAI_ENABLED:"true",OPENAI_API_KEY:"fake-key-for-unit-test",MG_OPENAI_TEST_EMAIL:"test@example.invalid"};
const wrap=(value:unknown)=>({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(value)}]}]});
describe("OpenAI receipt pilot",()=>{
  it("allows only a verified allowlisted staging account with an explicit switch and secret",()=>{
    expect(canUseOpenAiReceipt(env,"test@example.invalid",true)).toBe(true);
    expect(canUseOpenAiReceipt(env,"other@example.invalid",true)).toBe(false);
    expect(canUseOpenAiReceipt(env,"test@example.invalid",false)).toBe(false);
    expect(canUseOpenAiReceipt({...env,SUPABASE_URL:"https://production.invalid"},"test@example.invalid",true)).toBe(false);
    expect(canUseOpenAiReceipt({...env,MG_STAGING_OPENAI_ENABLED:"false"},"test@example.invalid",true)).toBe(false);
    expect(canUseOpenAiReceipt({...env,OPENAI_API_KEY:""},"test@example.invalid",true)).toBe(false);
  });
  it("uses the chosen direct model with private file input, no saved response and bounded output",()=>{
    const r=openAiReceiptRequest("data:application/pdf;base64,JVBERg==");
    expect(r.model).toBe("gpt-6.2-sol");
    expect(r.store).toBe(false);
    expect(r.max_output_tokens).toBe(4096);
    expect(r.input[1]?.content).toContainEqual({type:"input_file",filename:"justificatif.pdf",file_data:"data:application/pdf;base64,JVBERg=="});
  });
  it("uses image input for photos and screenshots",()=>{
    expect(openAiReceiptRequest("data:image/jpeg;base64,AAAA").input[1]?.content).toContainEqual({type:"input_image",image_url:"data:image/jpeg;base64,AAAA",detail:"high"});
  });
  it("retains separate invoice and order identifiers and exact prices across distinct items",()=>{
    const data=wrap({store:"MODYF",purchase_date:"2026-11-30",order_date:"2026-12-01",invoice_number:"008123",purchase_order_number:"CMD456",
      items:[{name:"Pantalon Classic",price:25},{name:"Chaussures de sécurité Carbon 290",price:80.77,model:"Carbon 290",brand:"Würth MODYF"}]});
    const result=readOpenAiReceiptResponse(data);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({name:"Pantalon Classic",price:"25.00",purchase_date:"2026-11-30",invoice_number:"008123",purchase_order_number:"CMD456",order_number:"008123"});
    expect(result[1]).toMatchObject({model:"Carbon 290",price:"80.77",order_date:"2026-12-01"});
  });
  it("rejects incomplete responses, refusals, unnamed items, and invalid dates",()=>{
    expect(readOpenAiReceiptResponse({status:"incomplete",output:[]})).toEqual([]);
    expect(readOpenAiReceiptResponse({status:"completed",output:[{type:"message",content:[{type:"refusal"}]}]})).toEqual([]);
    expect(readOpenAiReceiptResponse(wrap({items:[{name:null,price:25}]}))).toEqual([]);
    expect(readOpenAiReceiptResponse(wrap({purchase_date:"2026-02-31",items:[{name:"Aspirateur",price:25}]}))[0]?.purchase_date).toBeUndefined();
  });
});

describe("Receipt response diagnostics",()=>{
  it("distinguishes no products from incomplete, refused and rejected responses",()=>{
    expect(inspectOpenAiReceiptResponse(wrap({items:[]})).reason).toBe("empty");
    expect(inspectOpenAiReceiptResponse({status:"incomplete",output:[]} ).reason).toBe("incomplete");
    expect(inspectOpenAiReceiptResponse({status:"completed",output:[{type:"message",content:[{type:"refusal"}]}]}).reason).toBe("refusal");
    expect(inspectOpenAiReceiptResponse(wrap({items:[{name:null}]})).reason).toBe("invalid_items");
    expect(inspectOpenAiReceiptResponse(wrap({unexpected:true})).reason).toBe("invalid_response");
  });
  it("retains a recognizable tyre with uncertain quantity and no invented price",()=>{
    const r=inspectOpenAiReceiptResponse(wrap({store:"Allopneus",purchase_date:"2026-11-17",invoice_number:"00012345",quantity_uncertain:true,items:[{name:"Pneu Solus 4S HA32 XL",model:"Solus 4S HA32 XL",price:null}]}));
    expect(r.reason).toBe("ok");
    expect(r.warning).toContain("Quantité");
    expect(r.items[0]).toMatchObject({name:"Pneu Solus 4S HA32 XL",invoice_number:"00012345",purchase_date:"2026-11-17"});
    expect(r.items[0]?.price).toBeUndefined();
  });
  it("keeps absent header fields empty rather than inventing them",()=>{
    const r=inspectOpenAiReceiptResponse(wrap({store:"MODYF",purchase_date:null,invoice_number:null,purchase_order_number:null,quantity_uncertain:false,items:[{name:"Chaussures de sécurité Carbon 290",price:80.77}]}));
    expect(r.items[0]?.purchase_date).toBeUndefined();
    expect(r.items[0]?.order_number).toBeUndefined();
  });
});

describe("Partial receipts and metering",()=>{
  it("keeps recognized items rather than rejecting a whole receipt over one unreadable row",()=>{
    const r=inspectOpenAiReceiptResponse(wrap({invoice_number:"000123",items:[{name:"Pneu Solus 4S HA32 XL",price:75.58},{name:null,price:12.50}]}));
    expect(r.reason).toBe("ok");
    expect(r.items).toHaveLength(1);
    expect(r.items[0]?.invoice_number).toBe("000123");
    expect(r.warning).toContain("objets peuvent manquer");
  });
  it("does not mistake times or ISO dates for transaction identifiers",()=>{
    const r=inspectOpenAiReceiptResponse(wrap({invoice_number:"22h32",purchase_order_number:"2026-11-17",items:[{name:"Pneu Solus 4S"}]}));
    expect(r.items[0]?.invoice_number).toBeUndefined();
    expect(r.items[0]?.order_number).toBeUndefined();
  });
  it("reports genuine numeric usage, including cached input",()=>{
    expect(receiptTokenUsage({usage:{input_tokens:1234,output_tokens:256,input_tokens_details:{cached_tokens:512}}})).toEqual({input:1234,output:256,cached:512});
    expect(receiptTokenUsage({usage:{input_tokens:"1234",output_tokens:256}})).toBeUndefined();
    expect(receiptTokenUsage({usage:{input_tokens:1234,output_tokens:-1}})).toBeUndefined();
    expect(receiptTokenUsage({usage:{input_tokens:100,output_tokens:50,input_tokens_details:{cached_tokens:200}}})).toEqual({input:100,output:50,cached:100});
  });
});

describe("Multi-image receipt input",()=>{
  const header="data:image/png;base64,AAAA";
  const article="data:image/jpeg;base64,BBBB";
  it("sends complementary views in one request, in order",()=>{
    const r=openAiReceiptRequest([header,article]);
    expect(r.input[1]?.content).toEqual([{type:"input_text",text:"Analyse ce justificatif."},{type:"input_image",image_url:header,detail:"high"},{type:"input_image",image_url:article,detail:"high"}]);
    expect(r.input[0]?.content).toContain("ne compte jamais deux fois");
  });
  it("rejects mixed PDFs, too many images, invalid MIME and excessive combined size",()=>{
    expect(validateReceiptInputs([header,"data:application/pdf;base64,AAAA"])).toBeUndefined();
    expect(validateReceiptInputs(Array(6).fill(header))).toBeUndefined();
    expect(validateReceiptInputs(["data:image/heic;base64,AAAA"])).toBeUndefined();
    expect(validateReceiptInputs(Array(2).fill("data:image/png;base64,"+"A".repeat(4_000_000)))).toBeUndefined();
    expect(validateReceiptInputs([])).toBeUndefined();
    expect(validateReceiptInputs(header)).toEqual([header]);
  });
});
