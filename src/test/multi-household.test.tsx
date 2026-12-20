import { it, expect, vi, afterEach } from "vitest";
import { cleanup, render, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HouseholdSwitcher } from "@/components/HouseholdSwitcher";
import { useScopedItems } from "@/lib/items";
import { purchaseContext } from "@/lib/purchase-context";
import { fetchAuthenticatedExport } from "@/lib/authenticated-download";
import { rememberHousehold, chosenHousehold } from "@/lib/household-scope";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: mocks.getSession },
    from: mocks.from,
    rpc: async () => ({ data: "gratuit" }),
  },
}));
const choices = [
  { id: "A", created_by: "me", name: "Maison" },
  { id: "B", created_by: "friend", name: "Maison" },
];
const memberships = choices.map((h) => ({ household_id: h.id, households: h }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Inventory() {
  const rows = useScopedItems();
  return (
    <>
      <HouseholdSwitcher />
      {rows.map((row) => (
        <p key={row.id}>{row.name}</p>
      ))}
    </>
  );
}
it("passe entre deux foyers homonymes et les documents privés sans les mélanger", async () => {
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "me" } } } });
  mocks.from.mockImplementation(() => ({
    select: (cols: string) => ({
      eq: (field: string, value: string) => {
        if (cols.includes("households")) {
          expect([field, value]).toEqual(["user_id", "me"]);
          return { order: async () => ({ data: memberships }) };
        }
        return Promise.resolve({ data: [{ user_id: "me" }] });
      },
    }),
  }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(
    ["items"],
    [
      { id: "1", name: "Privé", household_id: null },
      { id: "2", name: "Lampe", household_id: "A" },
      { id: "3", name: "Casque", household_id: "B" },
    ],
  );
  render(
    <QueryClientProvider client={client}>
      <Inventory />
    </QueryClientProvider>,
  );
  await screen.findByText("Privé");
  for (const [id, visible] of [
    ["A", "Lampe"],
    ["B", "Casque"],
    ["", "Privé"],
  ] as const) {
    fireEvent.change(screen.getByRole("combobox"), { target: { value: id } });
    await screen.findByText(visible);
    for (const other of ["Lampe", "Casque", "Privé"].filter((s) => s !== visible))
      expect(screen.queryByText(other)).toBeNull();
  }
});
it("un accès retiré ne redirige pas vers un autre foyer et les comptes sont indépendants", () => {
  rememberHousehold("a", "B");
  expect(chosenHousehold("a", [{ id: "A" }])).toBeNull();
  expect(chosenHousehold("b", [{ id: "A" }])).toBe("A");
  expect(chosenHousehold("b", choices)).toBeNull();
});
it("empêche un nouvel achat pour un autre foyer et conserve la restauration du propriétaire", async () => {
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "me" } } } });
  mocks.from.mockImplementation(() => ({
    select: (fields: string) => ({
      eq: () =>
        fields === "household_id"
          ? Promise.resolve({ data: memberships })
          : { eq: () => ({ limit: async () => ({ data: [memberships[0]] }) }) },
    }),
  }));
  rememberHousehold("me", "B");
  await expect(purchaseContext(true)).rejects.toThrow("Choisissez");
  expect((await purchaseContext()).householdId).toBe("A");
  rememberHousehold("me", "A");
  expect((await purchaseContext(true)).householdId).toBe("A");
});
it.each([
  "inventaire-pdf",
  "assurance-pdf?from=2026-01-01&to=2026-12-31",
  "justificatifs-zip",
  "comptable-csv",
])("transmet le foyer choisi pour %s", async (path) => {
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "fixture" } } });
  const fetcher = vi.fn().mockResolvedValue(new Response("test"));
  vi.stubGlobal("fetch", fetcher);
  await fetchAuthenticatedExport(
    "/api/exports/" + path,
    "B",
    path === "inventaire-pdf" ? "POST" : "GET",
  );
  const url = new URL(fetcher.mock.calls[0]![0], "https://example.invalid");
  expect(url.searchParams.get("householdId")).toBe("B");
  if (path.includes("?")) expect(url.searchParams.get("to")).toBe("2026-12-31");
});
