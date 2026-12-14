import { describe, expect, it } from "vitest";
import { canShowReturnTracking, savedReplacementLetter,returnInputError } from "@/lib/return-flow";

describe("conditions du suivi de retour", () => {
  it("exige une lettre rédigée même si un renvoi existe", () => {
    expect(canShowReturnTracking(null, "2026-10-30")).toBe(false);
    expect(canShowReturnTracking({ text: "" }, "2026-10-30")).toBe(false);
  });
  it("exige un renvoi effectué même si la lettre existe", () => {
    expect(canShowReturnTracking({ text: "Demande de remplacement" }, null)).toBe(false);
  });
  it("autorise le suivi avec lettre et renvoi effectué", () => {
    expect(canShowReturnTracking({ text: "Demande de remplacement" }, "2026-10-30")).toBe(true);
  });
  it("restitue la lettre enregistrée pour la retrouver après rechargement", () => {
    expect(savedReplacementLetter({ text: "Lettre", senderName: "Florent", senderAddress: "Adresse", problem: "hs", details: "Panne" })).toEqual({ text: "Lettre", senderName: "Florent", senderAddress: "Adresse", problem: "hs", details: "Panne", warrantyType: "base" });
  });
});
it("conserve toutes les catégories de garantie des lettres enregistrées",()=>{
  for(const warrantyType of ["base","store","brand","constructor","extension","repair"]){
    expect(savedReplacementLetter({text:"Lettre",warrantyType})?.warrantyType).toBe(warrantyType);
  }
});
it("refuse un renvoi mal daté sans déduire une fin de possession",()=>{
  expect(canShowReturnTracking({text:"Lettre"},"2026-02-31")).toBe(false);
  expect(returnInputError({return_status:"sent",return_sent_date:"2027-01-01"},"2026-12-14")).not.toBeNull();
  expect(returnInputError({return_status:"refunded",return_sent_date:null},"2026-12-14")).toBeNull();
});
