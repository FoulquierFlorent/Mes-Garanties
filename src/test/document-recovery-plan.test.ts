import { describe, expect, it } from "vitest";
import { planRecovery, type InventoryFile, type Provenance, type RecoveryInput } from "../../experiments/document-recovery/recovery-plan";

const hash = "a".repeat(64);
const original: InventoryFile = { sourceKey: "old-folder/facture.jpg", sha256: hash, byteSize: 400, kind: "original" };
const proof: Provenance = { sourceKey: original.sourceKey, sha256: hash, byteSize: 400, ownerId: "owner-a", householdId: null, itemId: "item-a", evidenceId: "verified-source-record" };
const input = (overrides: Partial<RecoveryInput> = {}): RecoveryInput => ({ inventoryComplete: true, files: [original], verifiedProvenance: [], approvedTargets: [], ...overrides });
describe("offline orphan recovery planner", () => {
  it("preserves five synthetic originals and two OCR sidecars without attribution", () => {
    const files: InventoryFile[] = Array.from({ length: 5 }, (_, i) => ({ ...original, sourceKey: "old-" + i + "/facture.jpg" }));
    files.push({ ...original, sourceKey: "old-0/facture.jpg.ocr.txt", kind: "ocr" }, { ...original, sourceKey: "old-3/facture.jpg.ocr.txt", kind: "ocr" });
    const decisions = planRecovery(input({ files }));
    expect(decisions.map(d => d.file)).toEqual(files);
    expect(decisions.filter(d => d.state === "quarantine")).toHaveLength(5);
    expect(decisions.filter(d => d.state === "ocr_sidecar")).toHaveLength(2);
    expect(decisions.some(d => d.target)).toBe(false);
  });
  it("never plans recovery from an incomplete inventory, even with approval", () => {
    expect(planRecovery(input({ inventoryComplete: false, verifiedProvenance: [proof], approvedTargets: [proof] }))[0]?.reason).toBe("incomplete_inventory");
  });
  it("requires verified provenance, not simply an approval or a matching hash", () => {
    expect(planRecovery(input({ approvedTargets: [proof] }))[0]?.reason).toBe("missing_provenance");
    expect(planRecovery(input({ verifiedProvenance: [{ ...proof, sourceKey: "another/facture.jpg" }], approvedTargets: [proof] }))[0]?.reason).toBe("missing_provenance");
  });
  it("never accepts ambiguous original inventory keys", () => {
    const decisions = planRecovery(input({ files: [original, { ...original }], verifiedProvenance: [proof], approvedTargets: [proof] }));
    expect(decisions.every(d => d.reason === "ambiguous_source")).toBe(true);
  });
  it("rejects conflicting provenance and duplicate approvals", () => {
    expect(planRecovery(input({ verifiedProvenance: [proof, { ...proof, ownerId: "other" }], approvedTargets: [proof] }))[0]?.reason).toBe("conflicting_provenance");
    expect(planRecovery(input({ verifiedProvenance: [proof], approvedTargets: [proof, proof] }))[0]?.reason).toBe("missing_or_changed_approval");
  });
  it("rejects a changed hash, size or target", () => {
    for (const evidence of [{ ...proof, sha256: "b".repeat(64) }, { ...proof, byteSize: 401 }, { ...proof, ownerId: "" }]) {
      expect(planRecovery(input({ verifiedProvenance: [evidence], approvedTargets: [evidence] }))[0]?.reason).toBe("unverified_bytes_or_target");
    }
    for (const approval of [{ ...proof, ownerId: "b" }, { ...proof, householdId: "h" }, { ...proof, itemId: "other" }, { ...proof, evidenceId: "changed" }]) {
      expect(planRecovery(input({ verifiedProvenance: [proof], approvedTargets: [approval] }))[0]?.reason).toBe("missing_or_changed_approval");
    }
  });
  it("does not mistake OCR for an original even if mislabelled", () => {
    const file = { ...original, sourceKey: "old-folder/facture.jpg.ocr.txt" };
    const evidence = { ...proof, sourceKey: file.sourceKey };
    expect(planRecovery(input({ files: [file], verifiedProvenance: [evidence], approvedTargets: [evidence] }))[0]?.state).toBe("ocr_sidecar");
  });
  it("refuses malformed keys and invalid inventory metadata", () => {
    for (const file of [{ ...original, sourceKey: "../facture.jpg" }, { ...original, sourceKey: "a/b/c" }, { ...original, sha256: "bad" }, { ...original, byteSize: 0 }]) {
      expect(planRecovery(input({ files: [file] }))[0]?.reason).toBe("invalid_inventory_entry");
    }
  });
  it("allows explicit review of a verified target without requiring an item link", () => {
    const unclassified = { ...proof, itemId: null };
    expect(planRecovery(input({ verifiedProvenance: [unclassified], approvedTargets: [unclassified] }))[0]).toEqual({ file: original, state: "ready_for_review", reason: "verified_evidence_and_matching_approval", target: unclassified });
  });
  it("never deduplicates equal bytes across source folders or households", () => {
    const second = { ...original, sourceKey: "another/facture.jpg" };
    const secondProof = { ...proof, sourceKey: second.sourceKey, ownerId: "other", householdId: "other-household" };
    const decisions = planRecovery(input({ files: [original, second], verifiedProvenance: [proof, secondProof], approvedTargets: [proof, secondProof] }));
    expect(decisions).toHaveLength(2);
    expect(decisions.map(d => d.target?.ownerId)).toEqual(["owner-a", "other"]);
  });
  it("is deterministic and does not mutate the input", () => {
    const source = Object.freeze({ ...original });
    const p = Object.freeze({ ...proof });
    const args = input({ files: Object.freeze([source]), verifiedProvenance: Object.freeze([p]), approvedTargets: Object.freeze([p]) });
    const first = planRecovery(args);
    expect(planRecovery(args)).toEqual(first);
    expect(first[0]?.file).not.toBe(source);
    expect(first[0]?.target).not.toBe(p);
  });
});
