import { StagingMethods } from "@/components/StagingMethods";
import { useReceiptAiConsent } from "@/hooks/useReceiptAiConsent";
import { ReceiptAiPreference } from "@/components/ReceiptAiPreference";
import { memberFrameColor, FRAME_COLORS } from "@/lib/members";
import { RightBanner } from "@/components/RightBanner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { householdQuery, itemsQuery, removeHouseholdMembership, todayISO } from "@/lib/items";
import { itemWarranties, status } from "@/lib/warranty";
import { Bell, Check, Copy, CreditCard, LifeBuoy, KeyRound, Lock, Palette, Share2, Users } from "lucide-react";
import { StatTile, SettingRow } from "@/components/HouseholdUi";
import { PrivateProfile } from "@/components/PrivateProfile";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { PLAN_LABELS, type PlanId } from "@/lib/plans";
import { useUserId } from "@/hooks/useUserId";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FamilyInvitations } from "@/components/FamilyInvitations";
import { RemoveMember } from "@/components/RemoveMember";
import { NativeReminders } from "@/components/NativeReminders";
import { EmailAlertPreferences } from "@/components/EmailAlertPreferences";
import { DeleteAccount } from "@/components/DeleteAccount";
import { SignOutButton } from "@/components/SignOutButton";

export const Route = createFileRoute("/_authenticated/foyer")({
  head: () => ({ meta: [{ title: "Mon foyer — Mes garanties" }, { name: "description", content: "Partagez vos garanties avec votre foyer." }, { property: "og:title", content: "Mon foyer — Mes garanties" }, { property: "og:description", content: "Partagez vos garanties avec les membres de votre maison." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(householdQuery), context.queryClient.ensureQueryData(itemsQuery)]),
  component: FoyerPage,
});

function FoyerPage() {
  const { data: h, isFetching, isRefetchError } = useSuspenseQuery(householdQuery);
  const { data: items } = useSuspenseQuery(itemsQuery);
  const qc = useQueryClient();
  const [name, setName] = useState("Maison");
  const [code, setCode] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [ownerCode, setOwnerCode] = useState<{ household: string; value: string } | null>(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const me = useUserId();
  const receiptAiConsent = useReceiptAiConsent();
  const mine = h?.members.find((m) => m.user_id === me);
  const isOwner = !!mine && h?.created_by === mine.user_id;
  const canManage = isOwner && !isFetching && !isRefetchError;
  const [myName, setMyName] = useState("");
  useEffect(() => { setMyName(mine?.display_name ?? ""); }, [mine?.display_name, me]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["household"] }); qc.invalidateQueries({ queryKey: ["items"] }); };

  function refreshMembership() {
    // Hide the previous code even if the request lost its response after the commit.
    setOwnerCode(null);
    if (h) void qc.resetQueries({ queryKey: ["household-invitations", h.id] });
    refresh();
  }

  // Fetch the owner's code only when explicitly requested. Do not retain it
  // in the shared query cache, including on a failed or stale refresh.
  const visibleCode = canManage && ownerCode?.household === h?.id ? ownerCode?.value : undefined;
  useEffect(() => {
    if (!canManage) setOwnerCode(null);
  }, [canManage, h?.id]);

  async function toggleCode() {
    if (!h || !canManage || loadingCode) return;
    if (visibleCode) { setOwnerCode(null); return; }
    setLoadingCode(true);
    try {
      const { data, error } = await supabase.rpc("household_owner_code", { _household_id: h.id });
      if (error || !data || typeof data !== "string") throw new Error("owner_code_unavailable");
      setOwnerCode({ household: h.id, value: data });
    } catch {
      toast.error("Code indisponible. Réessayez en tant que propriétaire du foyer.");
    } finally { setLoadingCode(false); }
  }

  async function saveName() {
    if (!h) return;
    const uid = me ?? (await supabase.auth.getUser()).data.user?.id;
    if (!uid) return;
    const { error } = await supabase.from("household_members").update({ display_name: myName.trim() }).eq("household_id", h.id).eq("user_id", uid);
    if (error) { toast.error("Enregistrement impossible"); return; }
    toast.success("Prénom enregistré");
    refresh();
  }
  async function saveColor(color: string) {
    if (!h || !me) return;
    const { error } = await supabase.from("household_members").update({ color }).eq("household_id", h.id).eq("user_id", me);
    if (error) { toast.error("Enregistrement impossible"); return; }
    toast.success("Couleur enregistrée");
    refresh();
  }

  async function create() {
    const { error } = await supabase.rpc("create_household", { _name: name });
    if (error) { toast.error("Création impossible"); return; }
    toast.success("Foyer créé"); refresh();
  }
  async function join() {
    if (!code.trim() || joining) return;
    setJoining(true);
    try {
      // Ne jamais revenir à l’ancienne procédure, qui transférait les objets privés.
      const { data, error } = await supabase.rpc("join_household_private", { _code: code.trim().toUpperCase() });
      if (error?.code === "PGRST202") {
        toast.error("Le partage sécurisé est temporairement indisponible.");
        return;
      }
      if (error || !data) {
        toast.error("Adhésion non confirmée. Vérifiez le code avec le propriétaire.");
        return;
      }
      setCode("");
      toast.success("Vous avez rejoint le foyer");
      refresh();
    } catch {
      toast.error("Adhésion non confirmée. Vérifiez votre foyer avant de réessayer.");
    } finally {
      setJoining(false);
    }
  }

  async function leave() {
    if (leaving || !h || !mine || isOwner || h.members.length < 2) return;
    setLeaving(true);
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || data.user?.id !== mine.user_id) throw new Error("user_changed");
      await removeHouseholdMembership(h.id, mine.user_id);
      toast.success("Vous avez quitté le foyer.");
    } catch {
      toast.error("Départ non confirmé. Vérifiez votre foyer.");
    } finally {
      setLeaving(false);
      setOpen(null);
      // Do not retain shared documents and lists locally after leaving.
      qc.removeQueries({ type: "inactive", predicate: ({ queryKey }) =>
        ["maintenance", "receipts", "item-photos", "item-photo-names", "item-thumbnail"].includes(String(queryKey[0])) });
      void qc.resetQueries({ queryKey: ["items"] });
      void qc.resetQueries({ queryKey: ["household"] });
    }
  }

  if (h) {
    const today = todayISO();
    const hItems = items.filter((i) => i.household_id === h.id);
    const covered = hItems.filter((i) => itemWarranties(i).some((w) => status(w.end, today) !== "expired")).length;
    const toggle = (k: string) => setOpen(open === k ? null : k);
    const share = async () => {
      if (!visibleCode) return;
      const text = `Rejoignez notre foyer « ${h.name} » sur Mes garanties avec le code ${visibleCode}`;
      if (navigator.share) { try { await navigator.share({ title: "Mes garanties", text }); } catch { /* annulé */ } }
      else { try { await navigator.clipboard.writeText(text); toast.success("Message d'invitation copié"); } catch { toast.error("Impossible de copier le message."); } }
    };
    return (
      <main className="mx-auto max-w-xl px-4 py-8 [overflow-wrap:anywhere] sm:px-5 sm:py-10">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl sm:text-5xl">{h.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{h.members.length} membre{h.members.length > 1 ? "s" : ""}</p>
          </div>
          {canManage && <Button variant="outline" className="h-11" aria-expanded={!!visibleCode} disabled={loadingCode} onClick={toggleCode}><KeyRound />Code</Button>}
        </header>
        {canManage && visibleCode && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
            <p className="mr-auto break-all font-mono text-lg tracking-[0.08em] text-accent" aria-label={`Code d'invitation ${visibleCode}`}>{visibleCode}</p>
            <Button variant="outline" className="h-11" onClick={async () => { try { await navigator.clipboard.writeText(visibleCode); toast.success("Code copié"); } catch { toast.error("Impossible de copier le code."); } }}><Copy />Copier</Button>
            <Button className="h-11" onClick={share}><Share2 />Partager</Button>
          </div>
        )}
        <RightBanner variant="whisper" offset={10} className="mt-3" />

        <div className="mt-5 grid grid-cols-3 gap-2">
          <StatTile value={hItems.length} label={`objet${hItems.length > 1 ? "s" : ""}`} />
          <StatTile value={covered} label="encore couverts" />
          <StatTile value={h.members.length} label={`membre${h.members.length > 1 ? "s" : ""}`} />
        </div>

        <h2 className="mt-7 text-2xl">Membres</h2>
        <ul className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.25rem),1fr))] gap-2.5">
          {h.members.map((m) => {
            const frame = memberFrameColor(m.color, m.user_id);
            const n = m.display_name?.trim() || "Membre";
            const count = hItems.filter((i) => i.user_id === m.user_id).length;
            const isMe = m.user_id === me;
            return (
              <li key={m.user_id}>
                <Link to="/membre/$id" params={{ id: m.user_id }} aria-label={`${n}${isMe ? " (vous)" : ""}, ${count} objet${count > 1 ? "s" : ""}`} className="flex min-h-16 items-center gap-2.5 rounded-2xl border-2 bg-card p-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ borderColor: frame }}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full font-serif text-lg" style={{ background: `color-mix(in oklab, ${frame} 22%, transparent)` }}>{n.charAt(0).toUpperCase()}</span>
                  <span className="min-w-0">
                    <span className="block font-serif text-xl leading-tight">{n}</span>
                    <span className="block text-xs text-muted-foreground">{count} objet{count > 1 ? "s" : ""}{isMe ? " · Vous" : ""}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>

        <h2 className="mt-7 text-2xl">Paramètres</h2>
        <div className="mt-3 overflow-hidden rounded-xl border bg-card">
          {canManage && <SettingRow icon={<Users />} title="Gérer les membres" hint={h.plan === "famille" ? "Invitations et retrait" : "Retrait d'un membre"} open={open === "members"} onToggle={() => toggle("members")}>
            <FamilyInvitations householdId={h.id} plan={h.plan} />
            {h.members.some((m) => m.user_id !== h.created_by) ? (
              <ul className="mt-3 divide-y rounded-lg border">
                {h.members.filter((m) => m.user_id !== h.created_by).map((m) => {
                  const n = m.display_name?.trim() || "Membre";
                  return <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1"><span className="min-w-0 text-sm [overflow-wrap:anywhere]">{n}</span><RemoveMember householdId={h.id} userId={m.user_id} name={n} onSettled={refreshMembership} /></li>;
                })}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-foreground">Vous êtes le seul membre pour l'instant. Partagez le code pour inviter quelqu'un.</p>}
          </SettingRow>}
          {mine && (
            <SettingRow icon={<Bell />} title="Alertes de garantie" hint="Rappel par e-mail avant l'échéance" open={open === "alerts"} onToggle={() => toggle("alerts")}>
              <EmailAlertPreferences householdId={h.id} userId={mine.user_id} />
              <NativeReminders key={mine.user_id} user={mine.user_id} />
            </SettingRow>
          )}
          {mine && (
            <SettingRow icon={<Lock />} title="Mes informations privées" hint="Visibles par vous seul" open={open === "private"} onToggle={() => toggle("private")}>
              {mine.display_name?.trim() ? <PrivateProfile userId={mine.user_id} /> : <p className="text-sm text-muted-foreground">Enregistrez d'abord votre prénom dans « Personnalisation du profil ».</p>}
            </SettingRow>
          )}
          {mine && (
            <SettingRow icon={<Palette />} title="Personnalisation du profil" hint="Prénom et couleur" open={open === "profile"} onToggle={() => toggle("profile")}>
              <Label htmlFor="my-name">Votre prénom</Label>
              <div className="mt-1.5 flex gap-2">
                <Input id="my-name" value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="Prénom" className="h-11 min-w-0 flex-1" />
                <Button variant="outline" className="h-11 shrink-0" onClick={saveName}>Enregistrer</Button>
              </div>
              <p id="color-label" className="mt-4 text-sm font-medium">Couleur de mon profil</p>
              <div role="radiogroup" aria-labelledby="color-label" className="mt-2 flex flex-wrap gap-2.5">
                {FRAME_COLORS.map((c) => {
                  const sel = mine.color === c.key;
                  return (
                    <button key={c.key} type="button" role="radio" aria-checked={sel} aria-label={c.label} title={c.label} onClick={() => saveColor(c.key)}
                      className={`grid h-11 w-11 place-items-center rounded-full border ring-offset-2 ring-offset-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${sel ? "ring-2 ring-foreground" : ""}`} style={{ background: `var(--frame-${c.key})`, borderColor: "var(--border)" }}>
                      {sel && <Check className="h-4 w-4 rounded-full bg-card p-0.5 text-foreground" />}
                    </button>
                  );
                })}
              </div>
            </SettingRow>
          )}
          <SettingRow icon={<CreditCard />} title="Offre et abonnement" hint={PLAN_LABELS[h.plan as PlanId]} open={open === "plan"} onToggle={() => toggle("plan")}>
            <p className="text-sm">Offre actuelle du foyer : <strong className="font-medium">{PLAN_LABELS[h.plan as PlanId] ?? h.plan}</strong></p>
            <p className="mt-1 text-xs text-muted-foreground">Les droits d'abonnement sont gérés de manière sécurisée côté serveur.</p>
            <p className="mt-2 text-xs text-muted-foreground">Le dossier d'assurance est réservé aux offres Solo, Famille et Titane. <Link to="/tarifs" className="underline">Voir les tarifs</Link></p>
          </SettingRow>
          <SettingRow icon={<LifeBuoy />} title="Aide et assistance" hint="Contacter le support" open={open === "help"} onToggle={() => toggle("help")}>
            <p className="text-sm text-muted-foreground">Une question, un problème ou une demande de résiliation ? Écrivez-nous.</p>
            <Button asChild variant="outline" className="mt-3 h-auto min-h-11 max-w-full whitespace-normal"><Link to="/aide">Ouvrir le centre d'aide</Link></Button>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t pt-3 text-xs text-muted-foreground">
              <Link to="/mentions-legales" className="hover:underline">Mentions légales</Link>
              <Link to="/confidentialite" className="hover:underline">Confidentialité</Link>
              <Link to="/cgu" className="hover:underline">CGU</Link>
              <Link to="/suppression-compte" className="hover:underline">Suppression de compte</Link>
            </div>
          </SettingRow>
        </div>

        <h2 className="mt-7 text-sm font-semibold uppercase tracking-wider text-destructive">Zone sensible</h2>
        <div className="mt-2 space-y-4 rounded-xl border border-destructive/30 bg-card p-4">
          {mine && !isOwner && h.members.length === 1 && (
            <p className="text-sm">Vous êtes le dernier membre. Contactez l’assistance avant de quitter ce foyer pour conserver l’accès aux objets.</p>
          )}
          {mine && h.created_by && !isOwner && h.members.length > 1 && <section>
            <h3 className="font-sans text-sm font-medium">Quitter le foyer</h3>
            <p className="mt-1 text-sm text-muted-foreground">Vous ne verrez plus les objets partagés de « {h.name} ».</p>
            <AlertDialog>
              <AlertDialogTrigger asChild><Button variant="outline" disabled={leaving} className="mt-3 h-11 border-destructive/50 text-destructive">Quitter le foyer</Button></AlertDialogTrigger>
              <AlertDialogContent className="max-h-[85dvh] overflow-y-auto [overflow-wrap:anywhere]">
                <AlertDialogHeader>
                  <AlertDialogTitle>Quitter « {h.name} » ?</AlertDialogTitle>
                  <AlertDialogDescription>Vous perdrez l'accès aux objets, garanties et justificatifs partagés par ce foyer. Les objets que vous y avez ajoutés restent visibles pour les autres membres. Pour revenir, il vous faudra un nouveau code d'invitation.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction disabled={leaving} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={leave}>Quitter le foyer</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </section>}
          <div className={!isOwner ? "border-t pt-4" : undefined}>
            <DeleteAccount sharedItems={h.members.length > 1 ? items.filter((i) => i.user_id === me && i.household_id === h.id).length : 0} />
          </div>
        </div>
        <section className="mt-7 border-t pt-5">
          <h2 className="text-2xl">Mon compte</h2>
          <StagingMethods />
          <ReceiptAiPreference consent={receiptAiConsent} />
          <SignOutButton />
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-12">
      <h1 className="text-4xl sm:text-5xl">Partager en famille</h1>
      <RightBanner variant="whisper" offset={2} className="mt-3" />
      <p className="mt-3 text-muted-foreground">Créez un foyer et invitez les personnes de votre maison : tout le monde voit et gère les mêmes objets.</p>
      <div className="mt-8 space-y-3 rounded-lg border bg-card p-6">
        <Label>Nom du foyer</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
        {items.some((item) => item.household_id === null) && (
          <p className="text-sm text-muted-foreground">Créer votre propre foyer y déplacera vos objets personnels et leurs justificatifs. Les personnes que vous inviterez pourront les consulter et les modifier.</p>
        )}
        <Button className="w-full" onClick={create}>Créer mon foyer</Button>
      </div>
      <div className="mt-6 space-y-3 rounded-lg border bg-card p-6">
        <Label htmlFor="household-code">Rejoindre avec un code</Label>
        <Input id="household-code" disabled={joining} placeholder="Code du foyer" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        <p className="text-sm text-muted-foreground">Vos objets personnels et leurs justificatifs resteront privés. Les nouveaux objets ajoutés au foyer seront visibles par ses membres.</p>
        <Button variant="outline" className="h-auto min-h-11 w-full whitespace-normal" disabled={joining || !code.trim()} onClick={join}>{joining ? "Connexion…" : "Rejoindre le foyer"}</Button>
      </div>
      {me && <NativeReminders key={me} user={me} />}
      <DeleteAccount sharedItems={0} />
      <section className="mt-7 border-t pt-5">
        <h2 className="text-2xl">Mon compte</h2>
          <StagingMethods />
        <ReceiptAiPreference consent={receiptAiConsent} />
          <SignOutButton />
      </section>
    </main>
  );
}
