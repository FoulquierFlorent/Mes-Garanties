// Offline, read-only recovery planner. No database or storage client.
// Operate only on a protected copy of a complete inventory.
export type InventoryFile = {
  sourceKey: string;
  byteSize: number;
  sha256: string;
  kind: "original" | "ocr";
};
export type Provenance = {
  sourceKey: string;
  sha256: string;
  byteSize: number;
  ownerId: string;
  householdId: string | null;
  itemId: string | null;
  evidenceId: string;
};
export type Approval = {
  sourceKey: string;
  sha256: string;
  byteSize: number;
  ownerId: string;
  householdId: string | null;
  itemId: string | null;
  evidenceId: string;
};
export type RecoveryInput = {
  inventoryComplete: boolean;
  files: readonly InventoryFile[];
  // The trusted operator must verify evidence and approval independently.
  // An ID, name similarity or a claimed owner alone is not proof.
  verifiedProvenance: readonly Provenance[];
  approvedTargets: readonly Approval[];
};
export type RecoveryDecision = {
  file: InventoryFile;
  state: "quarantine" | "ocr_sidecar" | "ready_for_review";
  reason: string;
  target?: Provenance;
};
const hashValid = (hash: string) => /^[0-9a-f]{64}$/.test(hash);
const validKey = (key: string) => {
  const segments = key.split("/");
  return segments.length === 2 && segments.every(s => s.length > 0 && s !== "." && s !== ".." && !/[\\\u0000-\u001f\u007f]/.test(s));
};
const validFile = (file: InventoryFile) => validKey(file.sourceKey) &&
  Number.isSafeInteger(file.byteSize) && file.byteSize > 0 && hashValid(file.sha256) &&
  (file.kind === "original" || file.kind === "ocr");
const sameTarget = (p: Provenance, a: Approval) =>
  p.sourceKey === a.sourceKey && p.sha256 === a.sha256 && p.byteSize === a.byteSize &&
  p.ownerId === a.ownerId && p.householdId === a.householdId &&
  p.itemId === a.itemId && p.evidenceId === a.evidenceId;
const nonblank = (v: string) => typeof v === "string" && v.trim().length > 0;
const validProvenance = (p: Provenance) => nonblank(p.ownerId) && nonblank(p.evidenceId) &&
  (p.householdId === null || nonblank(p.householdId)) && (p.itemId === null || nonblank(p.itemId));

/** Plans review, not import. Never automatically assigns, deduplicates, deletes or moves bytes.
 * Even approved targets must be checked against current authoritative ownership and
 * access rights, and the original copied/verified again before any future import. */
export function planRecovery(input: RecoveryInput): RecoveryDecision[] {
  const keyCounts = new Map<string, number>();
  for (const f of input.files) keyCounts.set(f.sourceKey, (keyCounts.get(f.sourceKey) ?? 0) + 1);
  return input.files.map(file => {
    const quarantine = (reason: string): RecoveryDecision => ({ file: { ...file }, state: "quarantine", reason });
    if (!input.inventoryComplete) return quarantine("incomplete_inventory");
    if (!validFile(file)) return quarantine("invalid_inventory_entry");
    if (keyCounts.get(file.sourceKey) !== 1) return quarantine("ambiguous_source");
    if (file.kind === "ocr" || /\.ocr\.txt$/i.test(file.sourceKey)) {
      return { file: { ...file }, state: "ocr_sidecar", reason: "preserve_separately_not_an_original" };
    }
    const evidence = input.verifiedProvenance.filter(p => p.sourceKey === file.sourceKey);
    if (evidence.length !== 1) return quarantine(evidence.length === 0 ? "missing_provenance" : "conflicting_provenance");
    const p = evidence[0]!;
    if (!validProvenance(p) || p.sha256 !== file.sha256 || p.byteSize !== file.byteSize) return quarantine("unverified_bytes_or_target");
    const approvals = input.approvedTargets.filter(a => a.sourceKey === file.sourceKey);
    if (approvals.length !== 1 || !sameTarget(p, approvals[0]!)) return quarantine("missing_or_changed_approval");
    return { file: { ...file }, state: "ready_for_review", reason: "verified_evidence_and_matching_approval", target: { ...p } };
  });
}
