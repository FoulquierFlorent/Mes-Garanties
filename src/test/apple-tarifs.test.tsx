import { fireEvent, cleanup, screen, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import { Route } from "@/routes/tarifs";

const stubs = vi.hoisted(() => ({
  platform: vi.fn(),
  available: vi.fn(),
  getProducts: vi.fn(),
  restorePurchases: vi.fn(),
  getTransactions: vi.fn(),
  finishTransactions: vi.fn(),
  purchase: vi.fn(),
  start: vi.fn(),
  verify: vi.fn(),
  context: vi.fn(),
  query: { invalidateQueries: vi.fn() },
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: stubs.platform, isPluginAvailable: stubs.available },
  registerPlugin: (name: string) => (name === "MesGarantiesStoreKit" ? stubs : {}),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => stubs.query }));
vi.mock("@/lib/purchase-context", () => ({
  purchaseContext: stubs.context,
  readStoreCheckoutState: async () => null,
}));
vi.mock("@/lib/apple-subscriptions.functions", () => ({
  checkAppleSubscription: stubs.verify,
  startApplePurchase: stubs.start,
}));
vi.mock("@/lib/store-checkout.functions", () => ({ cancelStoreCheckout: vi.fn() }));
vi.mock("@/lib/google-play-purchases", () => ({ hasGooglePlayPurchases: () => false }));
vi.mock("@/components/RightBanner", () => ({ RightBanner: () => null }));
const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
const restore = () => screen.getByRole("button", { name: "Restaurer mes achats" });
const id = "777";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "false");
  vi.stubEnv("VITE_ENABLE_APPLE_RESTORE", "true");
  stubs.platform.mockReturnValue("ios");
  stubs.available.mockImplementation((name: string) => name === "MesGarantiesStoreKit");
  stubs.context.mockResolvedValue({
    householdId: "owner-home",
    session: { user: { id: "owner" }, access_token: "fixture" },
  });
  stubs.getTransactions.mockResolvedValue({ originalTransactionIds: [] });
  stubs.restorePurchases.mockResolvedValue({ originalTransactionIds: [id, id] });
  stubs.verify.mockResolvedValue({ persisted: true, active: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("restaure sur demande sans catalogue ni paiement et actualise le foyer une fois", async () => {
  render(<Page />);
  expect(restore()).toBeEnabled();
  expect(screen.queryByRole("button", { name: /Choisir/ })).toBeNull();
  expect(screen.queryByText("Mensuel")).toBeNull();
  expect(stubs.context).not.toHaveBeenCalled();
  fireEvent.click(restore());
  fireEvent.click(restore());
  await screen.findByText("Votre abonnement est actif.");
  expect(stubs.restorePurchases).toHaveBeenCalledTimes(1);
  expect(stubs.verify).toHaveBeenCalledExactlyOnceWith({
    data: { householdId: "owner-home", originalTransactionId: id },
    headers: { Authorization: "Bearer fixture" },
  });
  expect(stubs.finishTransactions).toHaveBeenCalledExactlyOnceWith({ originalTransactionId: id });
  expect(stubs.query.invalidateQueries).toHaveBeenCalledExactlyOnceWith({
    queryKey: ["household"],
  });
  for (const fn of [stubs.getProducts, stubs.getTransactions, stubs.start, stubs.purchase])
    expect(fn).not.toHaveBeenCalled();
});
it("invite à se connecter et ne demande pas les reçus avant connexion", async () => {
  stubs.context.mockRejectedValue(new Error("Connectez-vous pour gérer vos achats."));
  render(<Page />);
  fireEvent.click(restore());
  expect(await screen.findByRole("link", { name: "Se connecter" })).toHaveAttribute(
    "href",
    "/auth",
  );
  expect(stubs.restorePurchases).not.toHaveBeenCalled();
});
it.each(["indisponible", "absent", "expire"])(
  "ne confirme pas un droit Apple %s",
  async (state) => {
    if (state === "indisponible") stubs.verify.mockRejectedValue(new Error("indisponible"));
    if (state === "absent") stubs.verify.mockResolvedValue(null);
    if (state === "expire") stubs.verify.mockResolvedValue({ persisted: true, active: false });
    render(<Page />);
    fireEvent.click(restore());
    await screen.findByText(
      state === "indisponible" ? /Restauration impossible/ : /Aucun abonnement actif/,
    );
    expect(stubs.finishTransactions).toHaveBeenCalledTimes(state === "expire" ? 1 : 0);
    expect(stubs.query.invalidateQueries).not.toHaveBeenCalled();
    expect(stubs.purchase).not.toHaveBeenCalled();
    expect(restore()).toBeEnabled();
  },
);
it.each(["web", "sans-plugin", "ferme"])("ne propose pas StoreKit en mode %s", (mode) => {
  if (mode === "web") stubs.platform.mockReturnValue("web");
  if (mode === "sans-plugin") stubs.available.mockReturnValue(false);
  if (mode === "ferme") vi.stubEnv("VITE_ENABLE_APPLE_RESTORE", "false");
  render(<Page />);
  expect(screen.queryByText("Restaurer mes achats")).toBeNull();
  expect(stubs.restorePurchases).not.toHaveBeenCalled();
});
it("présente les six prix StoreKit avec les liens contractuels quand les souscriptions sont actives", async () => {
  vi.stubEnv("VITE_ENABLE_APPLE_PURCHASES", "true");
  vi.stubEnv("VITE_ENABLE_APPLE_RESTORE", "false");
  const refs = ["solo", "famille", "titane"];
  const periods = ["monthly", "yearly"];
  const prices = [
    ["2,99 €", "24,99 €"],
    ["4,99 €", "44,99 €"],
    ["9,99 €", "99,99 €"],
  ];
  stubs.getProducts.mockResolvedValue({
    products: refs.flatMap((name, i) =>
      periods.map((period, j) => ({
        id: "com.mesgaranties.app." + name + "." + period,
        displayPrice: prices[i]![j]!,
      })),
    ),
  });
  render(<Page />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Choisir Solo" })).toBeEnabled());
  expect(restore()).toBeEnabled();
  for (const [to, label] of [
    ["/cgu", /^Conditions d’utilisation( et de vente)?$/],
    ["/confidentialite", "Confidentialité"],
  ] as const)
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", to);
  for (const j of [0, 1]) {
    fireEvent.click(screen.getByRole("button", { name: j ? "Annuel" : "Mensuel" }));
    for (const row of prices) expect(screen.getByText(row[j]!)).toBeInTheDocument();
  }
  expect(stubs.purchase).not.toHaveBeenCalled();
});

it.each(["web", "ios"])("donne accès aux CGV et à la résiliation sur %s sans achat", async (platform) => {
  stubs.platform.mockReturnValue(platform);
  render(<Page />);
  expect(screen.getByRole("link", { name: "Conditions de vente Apple" })).toHaveAttribute("href", "/cgv");
  expect(screen.getByRole("link", { name: /Gérer ou résilier/ })).toHaveAttribute("href", "https://apps.apple.com/account/subscriptions");
  expect(stubs.purchase).not.toHaveBeenCalled();
});
