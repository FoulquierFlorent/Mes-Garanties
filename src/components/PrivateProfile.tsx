import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type P = { email: string; relation: string; phone: string; birth_date: string; address: string; notes: string };
const EMPTY: P = { email: "", relation: "", phone: "", birth_date: "", address: "", notes: "" };

/** Mes informations privées : visible uniquement par la personne connectée. */
export function PrivateProfile({ userId }: { userId: string }) {
  const [p, setP] = useState<P>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [loadedUser, setLoadedUser] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const ready = loadedUser === userId && !loadFailed;
  useEffect(() => {
    let active = true;
    setLoadedUser(null);
    setLoadFailed(false);
    setP(EMPTY);
    supabase.from("member_profiles").select("*").eq("user_id", userId).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) { setLoadFailed(true); return; }
      if (data) setP({ email: data.email ?? "", relation: data.relation ?? "", phone: data.phone ?? "", birth_date: data.birth_date ?? "", address: data.address ?? "", notes: data.notes ?? "" });
      setLoadedUser(userId);
    }, () => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [userId]);
  const set = (k: keyof P) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const { error } = await supabase.from("member_profiles").upsert({ user_id: userId, ...p, birth_date: p.birth_date || null, updated_at: new Date().toISOString() });
    setBusy(false);
    error ? toast.error("Enregistrement impossible") : toast.success("Informations privées enregistrées");
  };
  if (!ready) return <p role="status">{loadFailed ? "Impossible de charger vos informations privées. Rouvrez cette page pour réessayer." : "Chargement des informations privées…"}</p>;
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5 text-accent" />Privé : visible uniquement par vous, jamais par les autres membres.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="pp-email">E-mail</Label><Input id="pp-email" type="email" value={p.email} onChange={set("email")} /></div>
        <div className="space-y-1.5"><Label htmlFor="pp-rel">Lien familial</Label><Input id="pp-rel" placeholder="Père, fille, conjoint…" value={p.relation} onChange={set("relation")} /></div>
        <div className="space-y-1.5"><Label htmlFor="pp-phone">Téléphone</Label><Input id="pp-phone" type="tel" value={p.phone} onChange={set("phone")} /></div>
        <div className="space-y-1.5"><Label htmlFor="pp-birth">Date de naissance</Label><Input id="pp-birth" type="date" value={p.birth_date} onChange={set("birth_date")} /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="pp-addr">Adresse</Label><Input id="pp-addr" value={p.address} onChange={set("address")} /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="pp-notes">Autres renseignements</Label><Textarea id="pp-notes" rows={3} value={p.notes} onChange={set("notes")} /></div>
      </div>
      <Button className="mt-3 h-11 w-full sm:w-auto" onClick={save} disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</Button>
    </div>
  );
}
