import { describe,it,expect } from "vitest";
import { canUseOpenAiReceipt, openAiReceiptRequest, readOpenAiReceiptResponse } from "./receipt-openai";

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
