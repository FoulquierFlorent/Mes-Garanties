import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Item } from "@/lib/items";
import { fmt, todayISO } from "@/lib/items";
import {
  baseWarrantyEnd,
  daysLeft,
  itemWarranties,
  warrantyDetail,
  warrantyEnd,
  yearsLabel,
  type WarrantyDetail,
  type WarrantyKey,
} from "@/lib/warranty";
import { PrivateFileDialog } from "@/components/PrivateFileDialog";
import { uploadReceipt, receiptDisplayName } from "@/lib/receipt-upload";
import { WarrantyMarker } from "@/components/WarrantyMarker";
import { OfficialSources, WarrantyInfo } from "@/components/WarrantyInfo";
import { hiddenDefectDate, legalContextFromDetails } from "@/lib/legal-warranty";
import {
  insuranceCoverageError,
  insuranceCoverageFromDetails,
  type InsuranceCoverage,
} from "@/lib/insurance";
import { StatusBadge } from "@/components/HouseholdUi";
import { status, warrantyStatus } from "@/lib/warranty";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Rubrique } from "@/components/Rubrique";

/** Edit only the selected warranty; preserve all other details and private documents. */
export function ItemWarrantyDetails({ item }: { item: Item }) {
  const warranties = itemWarranties(item);
  const context = legalContextFromDetails(item.warranty_details);
  const defectDate = hiddenDefectDate(item.warranty_details);
  const insurance = insuranceCoverageFromDetails(item.warranty_details);
  const hasInsurance = Boolean(
    insurance.contract_number || insurance.start_date || insurance.end_date,
  );
  const showHiddenDefect = context?.seller === "particulier" || Boolean(defectDate);
  return (
    <div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {warranties.map((w) => {
          const detail = warrantyDetail(item, w.key);
          const start = detail.start_date || item.purchase_date;
          const remaining = daysLeft(w.end, todayISO());
          const months =
            w.key === "base" ? item.warranty_months : (item[`${w.key}_warranty_years`] ?? 0) * 12;
          const legallyExtended = w.key === "base" && baseWarrantyEnd(item) !== w.end;
          return (
            <article key={w.key} className="min-w-0 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-2 font-sans text-sm font-semibold">
                  <WarrantyMarker warrantyKey={w.key} />
                  <span className="min-w-0 break-words">{w.label}</span>
                </h3>
                <div className="flex items-center gap-1">
                  <StatusBadge value={warrantyStatus(item, w, todayISO())} />
                  <WarrantyInfo warrantyKey={w.key} />
                </div>
              </div>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">
                    {legallyExtended ? "Durée initiale" : "Durée"}
                  </dt>
                  <dd>{months % 12 === 0 ? yearsLabel(months / 12) : `${months} mois`}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">Début</dt>
                  <dd>{fmt(start)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">
                    {legallyExtended ? "Fin prolongée" : "Fin"}
                  </dt>
                  <dd>{fmt(w.end)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">Temps restant</dt>
                  <dd>
                    {start > todayISO() ? "À venir" : remaining < 0 ? "Expirée" : `${remaining} jour${remaining > 1 ? "s" : ""}`}
                  </dd>
                </div>
                <div className="pt-2">
                  <dt className="text-xs text-muted-foreground">
                    {w.key === "repair" ? "Réparateur" : "Organisme responsable"}
                  </dt>
                  <dd className="break-words">
                    {detail.provider ||
                      (w.key === "base" || w.key === "store"
                        ? item.store
                        : w.key === "brand" || w.key === "constructor"
                          ? item.brand
                          : null) ||
                      "Non renseigné"}
                  </dd>
                </div>
              </dl>
              {detail.conditions && (
                <p className="mt-3 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                  {detail.conditions}
                </p>
              )}
              {w.key !== "base" && <WarrantyDetailsEditor item={item} warrantyKey={w.key} />}
            </article>
          );
        })}
        {showHiddenDefect && (
          <article className="min-w-0 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-sans text-sm font-semibold">
                <WarrantyMarker warrantyKey="base" />
                Garantie des vices cachés
              </h3>
              <div className="flex items-center gap-1">
                <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                  À vérifier
                </span>
                <WarrantyInfo warrantyKey="vices_caches" />
              </div>
            </div>
            <p className="mt-3 text-sm">
              Protection légale potentiellement applicable, sans date d’expiration calculée à partir
              de l’achat.
            </p>
            {defectDate && (
              <p className="mt-2 text-sm">
                <span className="text-muted-foreground">Découverte du vice : </span>
                {fmt(defectDate)}
              </p>
            )}
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              L’action doit être engagée dans les 2 ans de la découverte du vice, sous réserve du
              délai maximal de 20 ans et des conditions légales.
            </p>
          </article>
        )}
        <article className="min-w-0 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex min-w-0 items-center gap-2 font-sans text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>Assurance casse ou vol</span>
            </h3>
            {insurance.end_date ? (
              <StatusBadge value={status(insurance.end_date, todayISO())} />
            ) : (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                {hasInsurance ? "À compléter" : "Non renseignée"}
              </span>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Suivi distinct des garanties légales et commerciales.
          </p>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-muted-foreground">Numéro de contrat</dt>
              <dd className="break-words">{insurance.contract_number || "Non renseigné"}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-muted-foreground">Début de couverture</dt>
              <dd>{insurance.start_date ? fmt(insurance.start_date) : "Non renseignée"}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-muted-foreground">Fin de couverture</dt>
              <dd>{insurance.end_date ? fmt(insurance.end_date) : "Non renseignée"}</dd>
            </div>
          </dl>
          <InsuranceCoverageEditor item={item} />
        </article>
        {warranties.length === 0 && !showHiddenDefect && (
          <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
            Informations à compléter : aucune garantie à date déterminée n’est enregistrée.
          </p>
        )}
      </div>
      <div className="mt-4">
        <OfficialSources />
      </div>
    </div>
  );
}

function InsuranceCoverageEditor({ item }: { item: Item }) {
  const qc = useQueryClient();
  const saved = insuranceCoverageFromDetails(item.warranty_details);
  const hasSavedInsurance = Boolean(saved.contract_number || saved.start_date || saved.end_date);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<InsuranceCoverage>(saved);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  useEffect(() => {
    setDraft(insuranceCoverageFromDetails(item.warranty_details));
  }, [item.warranty_details]);

  function cancel() {
    setDraft(saved);
    setErrorMessage("");
    setOpen(false);
  }

  async function save() {
    if (busy) return;
    const normalized = {
      contract_number: draft.contract_number.trim(),
      start_date: draft.start_date,
      end_date: draft.end_date,
    };
    const validationError = insuranceCoverageError(normalized);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }
    setBusy(true);
    setErrorMessage("");
    try {
      const existing =
        item.warranty_details &&
        typeof item.warranty_details === "object" &&
        !Array.isArray(item.warranty_details)
          ? item.warranty_details
          : {};
      const { error } = await supabase
        .from("items")
        .update({ warranty_details: { ...existing, damage_theft_insurance: normalized } })
        .eq("id", item.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["items"] });
      setOpen(false);
      toast.success("Assurance casse ou vol enregistrée");
    } catch {
      setErrorMessage("Enregistrement impossible. Vos informations restent dans le formulaire.");
      toast.error("Enregistrement impossible. Vos informations restent dans le formulaire.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <Rubrique
        compact
        title={hasSavedInsurance ? "Modifier l’assurance" : "Ajouter l’assurance"}
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <fieldset disabled={busy} className="mt-3 min-w-0 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="insurance-contract-number">Numéro de contrat</Label>
            <Input
              id="insurance-contract-number"
              className="h-11"
              value={draft.contract_number}
              onChange={(e) => setDraft({ ...draft, contract_number: e.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="insurance-start-date">Début de couverture</Label>
              <Input
                id="insurance-start-date"
                type="date"
                className="h-11 min-w-0"
                value={draft.start_date}
                onChange={(e) => setDraft({ ...draft, start_date: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="insurance-end-date">Fin de couverture</Label>
              <Input
                id="insurance-end-date"
                type="date"
                className="h-11 min-w-0"
                value={draft.end_date}
                onChange={(e) => setDraft({ ...draft, end_date: e.target.value })}
              />
            </div>
          </div>
          {errorMessage && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          <div className="safe-area-actions sticky bottom-0 space-y-2 border-t bg-card py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              className="h-auto min-h-11 w-full whitespace-normal"
              disabled={busy}
              onClick={save}
            >
              {busy ? "Enregistrement…" : "Enregistrer l’assurance"}
            </Button>
            <Button variant="outline" className="min-h-11 w-full" disabled={busy} onClick={cancel}>
              Annuler
            </Button>
          </div>
        </fieldset>
      </Rubrique>
    </div>
  );
}

function WarrantyDetailsEditor({ item, warrantyKey }: { item: Item; warrantyKey: WarrantyKey }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<WarrantyDetail>(() => warrantyDetail(item, warrantyKey));
  const [contract, setContract] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const details = item.warranty_details;
  useEffect(() => {
    if (!open) setDraft(warrantyDetail({ warranty_details: details }, warrantyKey));
  }, [details, warrantyKey, open]);
  const saved = warrantyDetail(item, warrantyKey);
  const years =
    warrantyKey === "base" ? item.warranty_months / 12 : item[`${warrantyKey}_warranty_years`];
  const previewEnd = years ? warrantyEnd(draft.start_date || item.purchase_date, years * 12) : null;
  function cancel() {
    setDraft(saved);
    setContract(null);
    setErrorMessage("");
    setOpen(false);
  }
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const name = saved.contract_file;
  const contractPath =
    typeof name === "string" &&
    name &&
    name !== "." &&
    name !== ".." &&
    !/[\\/%?#]/.test(name) &&
    !Array.from(name).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
      ? item.id + "/" + name
      : null;
  function openContract() {
    if (!contractPath) {
      toast.error("Contrat inaccessible");
      return;
    }
    setOpenedPath(contractPath);
  }
  async function save() {
    if (busy) return;
    setErrorMessage("");
    setBusy(true);
    try {
      const fileName = contract ? await uploadReceipt(item.id, contract) : saved.contract_file;
      const existing =
        item.warranty_details &&
        typeof item.warranty_details === "object" &&
        !Array.isArray(item.warranty_details)
          ? item.warranty_details
          : {};
      const detail = {
        provider: draft.provider?.trim() || "",
        start_date: draft.start_date || "",
        conditions: draft.conditions?.trim() || "",
        ...(fileName ? { contract_file: fileName } : {}),
      };
      const { error } = await supabase
        .from("items")
        .update({ warranty_details: { ...existing, [warrantyKey]: detail } })
        .eq("id", item.id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["items"] });
      await qc.invalidateQueries({ queryKey: ["receipts", item.id] });
      setContract(null);
      setOpen(false);
      toast.success("Informations de garantie enregistrées");
    } catch {
      setErrorMessage("Enregistrement impossible. Vos informations restent dans le formulaire.");
      toast.error("Enregistrement impossible. Vos informations restent dans le formulaire.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3">
      {name && contractPath && openedPath === contractPath && (
        <PrivateFileDialog
          bucket="receipts"
          path={contractPath}
          label={receiptDisplayName(name)}
          close={() => setOpenedPath(null)}
        />
      )}
      {saved.contract_file && (
        <Button
          size="sm"
          variant="outline"
          className="mb-2 min-h-11 w-full whitespace-normal"
          onClick={openContract}
        >
          <FileText className="h-4 w-4 shrink-0" />
          Consulter le contrat
        </Button>
      )}
      <Rubrique
        compact
        title="Modifier les informations"
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <fieldset disabled={busy} className="mt-3 min-w-0 space-y-3">
          <div className="space-y-1">
            <Label htmlFor={`${warrantyKey}-detail-provider`}>
              {warrantyKey === "repair" ? "Réparateur" : "Fournisseur"}
            </Label>
            <Input
              id={`${warrantyKey}-detail-provider`}
              className="h-11"
              value={draft.provider || ""}
              onChange={(e) => setDraft({ ...draft, provider: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${warrantyKey}-detail-start`}>
              {warrantyKey === "repair" ? "Date de réparation" : "Date de début"}
            </Label>
            <Input
              id={`${warrantyKey}-detail-start`}
              type="date"
              className="h-11 min-w-0"
              value={draft.start_date || ""}
              onChange={(e) => setDraft({ ...draft, start_date: e.target.value })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Sans date de début, la date d’achat est utilisée.
          </p>
          {previewEnd && (
            <p className="text-sm font-medium" role="status">
              Fin prévue : {fmt(previewEnd)}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor={`${warrantyKey}-detail-conditions`}>
              {warrantyKey === "repair"
                ? "Description de l’intervention"
                : "Conditions particulières"}
            </Label>
            <Textarea
              id={`${warrantyKey}-detail-conditions`}
              value={draft.conditions || ""}
              onChange={(e) => setDraft({ ...draft, conditions: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${warrantyKey}-detail-file`}>Contrat ou facture (photo ou PDF)</Label>
            <Input
              id={`${warrantyKey}-detail-file`}
              type="file"
              accept="image/*,application/pdf"
              className="h-11 min-w-0"
              onChange={(e) => setContract(e.target.files?.[0] ?? null)}
            />
          </div>
          {contract && <p className="break-all text-xs text-muted-foreground">{contract.name}</p>}
          {errorMessage && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          <div className="safe-area-actions sticky bottom-0 space-y-2 border-t bg-card py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              className="h-auto min-h-11 w-full whitespace-normal"
              disabled={busy}
              onClick={save}
            >
              {busy ? "Enregistrement…" : "Enregistrer les informations"}
            </Button>
            <Button variant="outline" className="min-h-11 w-full" disabled={busy} onClick={cancel}>
              Annuler
            </Button>
          </div>
        </fieldset>
      </Rubrique>
    </div>
  );
}
