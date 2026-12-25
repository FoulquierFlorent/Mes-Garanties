import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useUserId } from "@/hooks/useUserId";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Invitation = {
  id: string;
  email: string;
  expires_at: string;
  status: "pending" | "accepted" | "revoked";
  created_at: string;
  last_sent_at: string | null;
};

export function FamilyInvitations({ householdId, plan }: { householdId: string; plan: string }) {
  const me = useUserId();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const key = ["household-invitations", householdId];
  const canSend = plan === "famille";
  const { data: invitations = [], isError, isPending } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("household_invitations").select("id, email, expires_at, status, created_at, last_sent_at").eq("household_id", householdId).order("created_at", { ascending: false });
      if (error) throw error;
      return data as Invitation[];
    },
  });
  const visible = canSend ? invitations : invitations.filter((invitation) => invitation.status === "pending");
  if (!canSend && !isError && visible.length === 0) return null;

  async function sendEmail(address: string, token: string) {
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/invitation/${token}` },
    });
    if (error) throw error;
  }

  async function updatePending(id: string, changes: { status?: "revoked"; last_sent_at?: string }) {
    const { data, error } = await supabase.from("household_invitations")
      .update(changes)
      .eq("household_id", householdId)
      .eq("id", id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    return !error && data?.id === id;
  }

  async function issue(address: string, previous?: Invitation) {
    if (!me || !canSend || busy) return;
    if (!previous && invitations.some(i => i.status === "pending" && i.email.toLowerCase() === address)) {
      toast.error("Une invitation existe déjà. Utilisez Renvoyer pour remplacer son lien.");
      return;
    }
    setBusy(previous?.id ?? "new");
    try {
      if (previous && !await updatePending(previous.id, { status: "revoked" })) {
        toast.error("Invitation modifiée. Vérifiez la liste avant de renvoyer.");
        return;
      }
      const { data, error } = await supabase.from("household_invitations")
        .insert({ household_id: householdId, email: address, invited_by: me, last_sent_at: null })
        .select("id, token").single();
      if (error || !data?.token) throw new Error("creation_failed");
      try {
        await sendEmail(address, data.token);
      } catch {
        await updatePending(data.id, { status: "revoked" });
        throw new Error("delivery_failed");
      }
      const tracked = await updatePending(data.id, { last_sent_at: new Date().toISOString() });
      if (!previous) setEmail("");
      if (!tracked) toast.error("Envoi demandé. Vérifiez le statut de l’invitation.");
      else toast.success(previous ? "Nouvelle invitation envoyée. L’ancien lien est désactivé." : "Invitation envoyée par e-mail");
    } catch {
      toast.error("Envoi non confirmé. Vérifiez la liste avant de réessayer.");
    } finally {
      await qc.invalidateQueries({ queryKey: key });
      setBusy(null);
    }
  }

  function invite(event: React.FormEvent) {
    event.preventDefault();
    void issue(email.trim().toLowerCase());
  }

  async function revoke(invitation: Invitation) {
    setBusy(invitation.id);
    try {
      const revoked = await updatePending(invitation.id, { status: "revoked" });
      if (!revoked) throw new Error("invitation_not_pending");
      toast.success("Invitation révoquée");
    } catch {
      toast.error("Révocation non confirmée. Vérifiez le statut de l’invitation.");
    } finally {
      await qc.invalidateQueries({ queryKey: key });
      setBusy(null);
    }
  }

  return (
    <section className="mt-2 min-w-0 rounded-lg border bg-card p-3 [overflow-wrap:anywhere] sm:p-5">
      <h2 className="text-2xl">{canSend ? "Inviter par e-mail" : "Invitations en attente"}</h2>
      {canSend && <>
        <p className="mt-1 text-sm text-muted-foreground">La personne recevra un lien sécurisé pour créer son compte ou se connecter, puis confirmer son adhésion. Renvoyer une invitation invalide son ancien lien.</p>
        <form onSubmit={invite} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="family-invite-email">Adresse e-mail</Label>
            <Input id="family-invite-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nom@exemple.fr" />
          </div>
          <Button className="h-auto min-h-11 max-w-full whitespace-normal px-2" disabled={busy !== null || isError || isPending}><Mail />{busy === "new" ? "Envoi…" : "Envoyer l’invitation"}</Button>
        </form>
      </>}
      {isError && <p role="alert" className="mt-3 text-sm text-destructive">Impossible de charger les invitations. Rouvrez cette page pour réessayer.</p>}
      {!isError && visible.length > 0 && (
        <ul className="mt-5 divide-y">
          {visible.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span className="w-full min-w-0">{invitation.email}</span>
              <span className="text-xs text-muted-foreground">{invitation.status === "pending" ? (Date.parse(invitation.expires_at) <= Date.now() ? "Expirée" : "En attente") : invitation.status === "accepted" ? "Acceptée" : "Révoquée"}</span>
              {invitation.status === "pending" && (
                <span className="flex flex-wrap gap-1">
                  {canSend && <Button size="sm" variant="ghost" className="min-h-11" disabled={busy !== null} onClick={() => issue(invitation.email, invitation)}><RefreshCw />Renvoyer</Button>}
                  <Button size="sm" variant="ghost" className="min-h-11 text-destructive" disabled={busy !== null} onClick={() => revoke(invitation)}><X />Révoquer</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
