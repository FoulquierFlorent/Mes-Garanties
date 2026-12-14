import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { EMAIL_ALERT_OPTIONS, normalizeEmailAlertLead } from "@/lib/warranty-email";
import type { AlertKey } from "@/lib/warranty";
import { Label } from "@/components/ui/label";
import { TestEmailButton } from "@/components/TestEmailButton";
import { SENDER_EMAIL } from "@/lib/email-sender";

export function EmailAlertPreferences({ householdId, userId }: { householdId: string; userId: string }) {
  const [lead, setLead] = useState<AlertKey>("1m");
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    supabase.from("household_members").select("email_alert_lead, email_alerts_enabled").eq("household_id", householdId).eq("user_id", userId).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) { setLoadFailed(true); toast.error("Impossible de charger vos préférences de rappel"); }
        if (data) { setLead(normalizeEmailAlertLead(data.email_alert_lead)); setEnabled(data.email_alerts_enabled === true); }
        setLoading(false);
      }, () => {
        if (!active) return;
        setLoadFailed(true);
        setLoading(false);
        toast.error("Impossible de charger vos préférences de rappel");
      });
    return () => { active = false; };
  }, [householdId, userId]);

  async function save(next: AlertKey, nextEnabled = enabled) {
    const prev = lead;
    const prevEnabled = enabled;
    setLead(next);
    setEnabled(nextEnabled);
    setBusy(true);
    try {
      const { data, error } = await supabase.from("household_members").update({ email_alert_lead: next, email_alerts_enabled: nextEnabled }).eq("household_id", householdId).eq("user_id", userId).select("email_alert_lead, email_alerts_enabled").maybeSingle();
      if (error || !data || data.email_alerts_enabled !== nextEnabled || data.email_alert_lead !== next) throw error ?? new Error("not_saved");
      toast.success("Préférences de rappel enregistrées");
    } catch {
      setLead(prev);
      setEnabled(prevEnabled);
      toast.error("Enregistrement impossible, réessayez");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div aria-labelledby="email-alert-title">
      <h3 id="email-alert-title" className="sr-only">Alertes de garantie</h3>
      <p className="text-sm text-muted-foreground">Un e-mail par objet, envoyé depuis <span className="font-medium text-foreground">{SENDER_EMAIL}</span> à l’adresse de votre compte.</p>
      <p className="mt-2 text-xs text-muted-foreground">Le délai d’e-mail est personnel. Les objets réglés sur « Aucune » ne génèrent aucun e-mail automatique.</p>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} disabled={loading || busy || loadFailed} onChange={(event) => void save(lead, event.target.checked)} />Recevoir les rappels par e-mail</label>
      <div className="mt-3 space-y-1.5">
        <Label htmlFor="email-alert-lead">Me prévenir</Label>
        <select id="email-alert-lead" value={lead} disabled={loading || busy || loadFailed || !enabled} onChange={(event) => void save(event.target.value as AlertKey)} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
          {EMAIL_ALERT_OPTIONS.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select>
        <p className="text-xs text-muted-foreground" aria-live="polite">{loadFailed ? "Réglage indisponible. Rouvrez cette page pour réessayer." : loading ? "Chargement…" : busy ? "Enregistrement…" : "Enregistré automatiquement."}</p>
      </div>
      <TestEmailButton />
    </div>
  );
}
