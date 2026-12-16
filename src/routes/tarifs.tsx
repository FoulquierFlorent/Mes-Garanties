import { RightBanner } from "@/components/RightBanner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { readStoreCheckoutState } from "@/lib/purchase-context";
import {
  buyGooglePlayProduct,
  hasGooglePlayPurchases,
  listGooglePlayProducts,
  syncGooglePlayPurchases,
} from "@/lib/google-play-purchases";
import {
  appleProductId,
  buyAppleProduct,
  hasApplePurchases,
  hasAppleRestore,
  listAppleProducts,
  syncApplePurchases,
} from "@/lib/apple-purchases";
import {
  INDIVIDUAL_PLANS,
  SOLO_PLAN,
  FAMILY_PLAN,
  PRO_PLANS,
  bestSavingsPercent,
  formatEuro,
  savingsPercent,
  yearlySavings,
  type PlanSpec,
  type PlanId,
} from "@/lib/plans";

export const Route = createFileRoute("/tarifs")({
  head: () => ({
    meta: [
      { title: "Tarifs — Mes garanties" },
      {
        name: "description",
        content:
          "Gratuit, Solo 2,99 € par mois, Famille 4,99 € par mois, et Titane Pro 9,99 € par mois pour les professionnels.",
      },
      {
        property: "og:title",
        content: "Tarifs — Mes garanties",
      },
      {
        property: "og:description",
        content:
          "Gratuit, Solo 2,99 € par mois, Famille 4,99 € par mois, et Titane Pro 9,99 € par mois pour les professionnels.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Tarifs,
});

type Period = "monthly" | "yearly";
type Store = "apple" | "google";
const storeName = { apple: "l’App Store", google: "Google Play" };

function PeriodToggle({
  period,
  onChange,
  native,
}: {
  period: Period;
  onChange: (p: Period) => void;
  native: boolean;
}) {
  return (
    <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div
        role="group"
        aria-label="Période de facturation"
        className="inline-flex rounded-full border bg-card p-1"
      >
        {(["monthly", "yearly"] as Period[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={period === p}
            onClick={() => onChange(p)}
            className={`rounded-full px-5 py-2 text-sm transition-colors ${
              period === p
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {p === "monthly" ? "Mensuel" : "Annuel"}
          </button>
        ))}
      </div>
      {!native && (
        <p className="text-sm text-muted-foreground">
          Paiement à l'année : jusqu'à {bestSavingsPercent()} % d'économies.
        </p>
      )}
    </div>
  );
}

type NativeOffer = { price: string | undefined; busy: boolean; buy: () => void };

function PlanCard({
  plan,
  period,
  apple,
}: {
  plan: PlanSpec;
  period: Period;
  apple: NativeOffer | undefined;
}) {
  const yearly = period === "yearly";
  return (
    <div
      className={`flex flex-col rounded-lg border bg-card p-8 ${
        plan.recommended ? "border-accent/60 ring-1 ring-accent/30" : ""
      }`}
    >
      {plan.recommended && (
        <p className="text-xs uppercase tracking-[0.2em] text-accent">Recommandé</p>
      )}
      <h2 className="text-3xl">{plan.name}</h2>
      <p className="mt-3 text-muted-foreground">{plan.description}</p>

      <div className="mt-6">
        {plan.monthly === null ? (
          <p className="text-3xl font-semibold">
            0 €<span className="text-base font-normal text-muted-foreground"> pour toujours</span>
          </p>
        ) : (
          <>
            <p className="text-4xl font-semibold">
              {apple
                ? (apple.price ?? "Indisponible")
                : formatEuro(yearly ? (plan.yearly ?? 0) : plan.monthly)}
              <span className="text-base font-normal text-muted-foreground">
                {" "}
                / {yearly ? "an" : "mois"}
              </span>
            </p>
            {!apple && (
              <p className="mt-1 text-sm text-muted-foreground">
                {yearly
                  ? `soit ${formatEuro((plan.yearly ?? 0) / 12)} par mois`
                  : `ou ${formatEuro(plan.yearly ?? 0)} par an`}
              </p>
            )}
            {yearly && !apple && (
              <p className="mt-3 inline-block rounded-full bg-accent/10 px-3 py-1 text-sm text-accent">
                Vous économisez {formatEuro(yearlySavings(plan))} ({savingsPercent(plan)} %)
              </p>
            )}
          </>
        )}
      </div>

      <ul className="mt-6 space-y-2 text-sm">
        {plan.items.map((i) => (
          <li key={i} className="flex gap-2">
            <Check className="h-4 w-4 shrink-0 text-accent" />
            {i}
          </li>
        ))}
      </ul>

      {apple ? (
        <Button className="mt-8 w-full" disabled={!apple.price || apple.busy} onClick={apple.buy}>
          {plan.cta}
        </Button>
      ) : plan.monthly !== null ? (
        <p className="mt-8 text-sm text-muted-foreground">
          Souscription depuis l’application mobile lorsque la formule est disponible dans votre
          boutique.
        </p>
      ) : (
        <Button asChild className="mt-8 w-full">
          <Link to="/auth">{plan.cta}</Link>
        </Button>
      )}
    </div>
  );
}

function Tarifs() {
  const [period, setPeriod] = useState<Period>("monthly");
  const [store, setStore] = useState<Store | null>(null);
  const native = store !== null;
  const restoreOnly = store === "apple" && !hasApplePurchases();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [checkoutState, setCheckoutState] =
    useState<Awaited<ReturnType<typeof readStoreCheckoutState>>>(null);
  const inProgress = useRef(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const currentStore = hasAppleRestore() ? "apple" : hasGooglePlayPurchases() ? "google" : null;
    if (!currentStore) return;
    setStore(currentStore);
    // In a restoration-only build, do not list offers or inspect receipts
    // until the user explicitly requests a restore.
    if (currentStore === "apple" && !hasApplePurchases()) return;
    let current = true;
    const listProducts = currentStore === "apple" ? listAppleProducts : listGooglePlayProducts;
    void listProducts()
      .then(({ products }) => {
        if (current)
          setPrices(
            Object.fromEntries(products.map((product) => [product.id, product.displayPrice])),
          );
      })
      .catch(() => {
        if (current)
          setMessage(
            `Impossible de charger les prix de ${storeName[currentStore]}. Rouvrez cette page pour réessayer.`,
          );
      });
    async function refreshTransactions() {
      if (document.visibilityState !== "visible" || inProgress.current) return;
      inProgress.current = true;
      setBusy(true);
      try {
        const result =
          currentStore === "apple"
            ? await syncApplePurchases(false)
            : await syncGooglePlayPurchases();
        if (result === "active") {
          await queryClient.invalidateQueries({ queryKey: ["household"] });
        }
      } catch {
        // The public pricing page also opens before sign-in.
      } finally {
        const state = await readStoreCheckoutState().catch(() => null);
        inProgress.current = false;
        if (current) {
          setCheckoutState(state);
          setBusy(false);
        }
      }
    }
    void refreshTransactions();
    document.addEventListener("visibilitychange", refreshTransactions);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", refreshTransactions);
    };
  }, [queryClient]);

  async function runPurchase(productId?: string) {
    if (!store || inProgress.current || (productId && restoreOnly)) return;
    inProgress.current = true;
    setBusy(true);
    setMessage("");
    try {
      const buy = store === "apple" ? buyAppleProduct : buyGooglePlayProduct;
      const restore = store === "apple" ? () => syncApplePurchases(true) : syncGooglePlayPurchases;
      const result = productId ? await buy(productId) : await restore();
      setCheckoutState(await readStoreCheckoutState().catch(() => null));
      if (result === "active") {
        await queryClient.invalidateQueries({ queryKey: ["household"] });
        setMessage("Votre abonnement est actif.");
      } else if (result === "sandbox") {
        setMessage("Transaction de test vérifiée.");
      } else if (result === "pending") {
        setMessage("La boutique attend encore la confirmation de l’achat.");
      } else if (result === "unchanged") {
        setMessage("Cette formule et cette durée sont déjà actives.");
      } else if (result === "checkout_blocked") {
        setMessage(
          "Un achat est peut-être en cours ou en attente de vérification. Vérifiez la boutique d’origine ou utilisez Restaurer mes achats avant de réessayer.",
        );
      } else if (result === "already_subscribed") {
        setMessage(
          "Un abonnement Mes Garanties est déjà actif ou en attente. Gérez-le dans la boutique d’origine ou utilisez Restaurer mes achats.",
        );
      } else if (result === "unconfirmed") {
        setMessage(
          productId
            ? "Achat en cours de vérification. Si besoin, utilisez Restaurer mes achats."
            : "Aucun abonnement actif n’a été retrouvé pour ce compte.",
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Connectez-vous pour gérer vos achats.") {
        setMessage(error.message);
        return;
      }
      setMessage(
        !productId && store === "apple"
          ? "Restauration impossible. Vérifiez votre connexion et le compte propriétaire du foyer, puis réessayez."
          : "Impossible de confirmer l’achat. Vérifiez que vous êtes connecté au compte propriétaire de votre foyer, puis utilisez Restaurer mes achats.",
      );
    } finally {
      setBusy(false);
      inProgress.current = false;
    }
  }

  function nativeOffer(plan: Exclude<PlanId, "gratuit">): NativeOffer | undefined {
    if (!native) return undefined;
    const productId = store === "apple" ? appleProductId(plan, period) : `${plan}.${period}`;
    return {
      price: prices[productId],
      busy,
      buy: () => {
        void runPurchase(productId);
      },
    };
  }

  const originStore = checkoutState?.unresolved_store;
  const otherStore = (originStore === "apple" || originStore === "google") && originStore !== store;
  return (
    <main className="mx-auto max-w-6xl px-5 py-20">
      <h1 className="text-5xl">Tarifs</h1>
      <DeliveryPanel />
      <RightBanner variant="whisper" offset={4} className="mt-3" />
      <p className="mt-4 max-w-2xl text-muted-foreground">
        {restoreOnly
          ? "Vous avez déjà un abonnement Apple ? Restaurez vos achats avec le compte propriétaire du foyer. Aucun nouvel achat ne sera lancé."
          : store
            ? `Les abonnements se renouvellent automatiquement. Vous pouvez les gérer depuis ${storeName[store]}.`
            : "Le compte Gratuit peut être créé sur le site. Les achats d’abonnement se font dans l’application mobile lorsque la formule est disponible dans votre boutique."}
      </p>

      {!restoreOnly && <PeriodToggle period={period} onChange={setPeriod} native={native} />}
      {native && (
        <div className="mt-4 space-y-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              void runPurchase();
            }}
          >
            Restaurer mes achats
          </Button>
          <p className="text-sm text-muted-foreground" role="status">
            {message}
          </p>
          {otherStore && (
            <p className="text-sm text-muted-foreground">
              Un achat reste à vérifier dans {storeName[originStore]}. Ouvrez Mes Garanties sur un
              appareil utilisant cette boutique, puis choisissez « Restaurer mes achats ». Si vous
              n’avez plus accès à cet appareil,{" "}
              <Link to="/aide" className="underline">
                contactez l’assistance
              </Link>
              .
            </p>
          )}
          {checkoutState?.billing_overlap && (
            <div className="rounded-md border p-3 text-sm" role="status">
              <p className="font-medium">Deux abonnements actifs pour ce foyer</p>
              <p>
                Vérifiez les reçus de l’App Store et de Google Play. Si vous avez payé deux fois,
                contactez la boutique qui a encaissé le paiement à rembourser. Résilier un
                abonnement arrête son renouvellement. Le remboursement se demande séparément.
              </p>
              <p className="mt-1">
                <a className="underline" href="https://reportaproblem.apple.com/">
                  Vérifier mes achats Apple
                </a>
                {" · "}
                <a
                  className="underline"
                  href="https://support.google.com/googleplay/answer/2479637?hl=fr"
                >
                  Remboursements Google Play
                </a>
                {" · "}
                <Link to="/aide" className="underline">
                  Assistance Mes Garanties
                </Link>
              </p>
            </div>
          )}
          {message === "Connectez-vous pour gérer vos achats." && (
            <Link to="/auth" className="text-sm underline">
              Se connecter
            </Link>
          )}
          <p className="text-sm text-muted-foreground">
            <Link to="/cgu" className="underline">
              Conditions d’utilisation
            </Link>
            {" · "}
            <Link to="/confidentialite" className="underline">
              Confidentialité
            </Link>
          </p>
        </div>
      )}

      {!restoreOnly && (
        <>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {INDIVIDUAL_PLANS.map((p) => (
              <PlanCard
                key={p.name}
                plan={p}
                period={period}
                apple={
                  p === SOLO_PLAN
                    ? nativeOffer("solo")
                    : p === FAMILY_PLAN
                      ? nativeOffer("famille")
                      : undefined
                }
              />
            ))}
          </div>

          <section className="mt-16 rounded-lg border bg-card/50 p-8">
            <h2 className="text-3xl">Pour les professionnels</h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Une offre pensée pour le matériel de travail : factures exportables pour la
              comptabilité, inventaire du parc et dossier d'assurance prêt à envoyer.
            </p>
            <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
              {PRO_PLANS.map((p) => (
                <PlanCard key={p.name} plan={p} period={period} apple={nativeOffer("titane")} />
              ))}
              <ul className="grid gap-3 self-center text-sm sm:grid-cols-2">
                {PRO_PLANS.flatMap((p) => p.items).map((i) => (
                  <li key={i} className="flex gap-2">
                    <Check className="h-4 w-4 shrink-0 text-accent" />
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function DeliveryPanel() {
  const [stamp,setStamp]=useState("");
  const [status,setStatus]=useState("Chargement");
  const [canSend,setCanSend]=useState(false);
  const slot="mg-apple-local-preflight";
  const send=async(action:string, proof:string)=>{
    const r=await fetch("/api/apple/notifications?check=apple-delivery",{
      method:"POST",redirect:"error",cache:"no-store",
      headers:{"content-type":"text/plain","X-MG-Diagnostic":action},body:proof});
    if(!r.ok || !r.headers.get("content-type")?.startsWith("text/plain")) return "Contrôle impossible · HTTP "+r.status;
    return (await r.text()).slice(0,120);
  };
  useEffect(()=>{
    if (location.hash!=="#apple-delivery" || !/^https:\/\/id-preview--[0-9a-f-]{36}\.lovable\.app$/.test(location.origin)) return;
    if(sessionStorage.getItem(slot)==="used") {setStamp("Déjà lancé");setStatus("Ne pas renvoyer");return;}
    const hex = (a:Uint8Array)=>Array.from(a,v=>v.toString(16).padStart(2,"0")).join("");
    const proof = sessionStorage.getItem(slot) || hex(crypto.getRandomValues(new Uint8Array(32)));
    sessionStorage.setItem(slot,proof);
    let cancel=false;
    (async()=>{
      const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(proof))));
      if (cancel) return;
      setStamp(digest);
      const ready=digest==="af8da78b98d038f39d0db00b28ebdfa6a8bac071f751d7df99c4cbcb595a588b"?await send("ready",proof):await send("ping","");
      if (!cancel) {setStatus(ready);setCanSend(ready==="Prêt");}
    })().catch(()=>setStatus("Contrôle indisponible"));
    return ()=>{cancel=true};
  },[]);
  if(!stamp)return null;
  return <section><h2>Vérification Apple après diagnostic</h2>
   <p>Empreinte publique de cette session · {stamp}</p>
   <p role="status">{status}</p>
   <Button disabled={!canSend} onClick={async()=>{
     const proof=sessionStorage.getItem(slot);
     if (!canSend || !proof || proof==="used") return;
     sessionStorage.setItem(slot,"used");
     setCanSend(false);setStatus("Contrôle en cours");
     try {setStatus(await send("test",proof))} catch {setStatus("État indéterminé · ne pas renvoyer")}
   }}>Demander le test unique</Button>
  </section>;
}
