import {chosenHousehold} from "@/lib/household-scope";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ComponentType, type ReactNode, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/foyer";
import { Route as Invitation } from "@/routes/invitation.$token";

const api = vi.hoisted(() => ({
  me: "owner" as string | null,
  from: vi.fn(),
  getUser: vi.fn(),
  getSession: vi.fn(),
  send: vi.fn(),
  insert: vi.fn(),
  navigate: vi.fn(),
  rpc: vi.fn(),
  remove: vi.fn(),
  update: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/family-invitation.functions", () => ({ sendFamilyInvitation: api.send }));
vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<typeof import("@tanstack/react-start")>()),
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: api.from,
    auth: { getUser: api.getUser, getSession: api.getSession },
    rpc: api.rpc,
  },
}));
vi.mock("sonner", () => ({ toast: { success: api.success, error: api.error } }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useParams: () => ({ token: "invitation-test" }),
  }),
  useNavigate: () => api.navigate,
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/hooks/useUserId", () => ({ useUserId: () => api.me }));
vi.mock("@/hooks/useReceiptAiConsent", () => ({ useReceiptAiConsent: () => ({}) }));
vi.mock("@/components/ReceiptAiPreference", () => ({ ReceiptAiPreference: () => null }));
vi.mock("@/components/DeleteAccount", () => ({ DeleteAccount: () => null }));
vi.mock("@/components/SignOutButton", () => ({ SignOutButton: () => null }));
vi.mock("@/components/RightBanner", () => ({ RightBanner: () => null }));

const Page = Route.options.component as ComponentType;
const owner = { user_id: "owner", display_name: "Ana" };
const guest = { user_id: "guest", display_name: "Max" };
const home = {
  id: "home",
  created_by: "owner",
  name: "Maison",
  invite_code: "ABCDEF123456",
  plan: "famille",
};
const pending = { id: "pending-1", email: "max@example.invalid", status: "pending" };
let client: QueryClient;
const mutation = {
  eq: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};

function show(plan = "famille") {
  client.setQueryData(["household"], {uid:api.me,choices:[],active:{ ...home, plan, members: [owner, guest] }});
  client.setQueryData(["items"], []);
  client.setQueryData(["household-invitations", home.id], [pending]);
  api.rpc.mockResolvedValue({ data: plan });
  render(
    <QueryClientProvider client={client}>
      <Suspense>
        <Page />
      </Suspense>
    </QueryClientProvider>,
  );
}

function confirmRemoval() {
  fireEvent.click(screen.getByRole("button", { name: /Gérer les membres/ }));
  const remove = screen.getByRole("button", { name: "Retirer" });
  fireEvent.click(remove);
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText("Retirer Max du foyer ?")).toBeInTheDocument();
  expect(api.remove).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Confirmer le retrait" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  api.me = "owner";
  api.getSession.mockImplementation(async()=>({data:{session:{user:{id:api.me}}}}));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  api.getUser.mockResolvedValue({ data: { user: { id: "guest" } } });
  api.remove.mockReturnValue(mutation);
  api.update.mockReturnValue(mutation);
  mutation.maybeSingle.mockResolvedValue({ data: { user_id: guest.user_id }, error: null });
  api.from.mockImplementation((table: string) => {
    if (table === "items") return { select: () => ({ order: async () => ({ data: [] }) }) };
    if (table === "household_invitations")
      return {
        update: api.update,
        insert: api.insert,
        select: () => ({
          eq: () => ({ order: async () => ({ data: [{ ...pending, status: "revoked" }] }) }),
        }),
      };
    if (table !== "household_members") throw new Error(table);
    return {
      delete: api.remove,
      select: (columns: string) => ({
        eq: () => columns.startsWith("household_id") ? ({
          order: async () => ({
            data:
              api.me === "guest"
                ? []
                : [{
                    household_id: home.id,
                    households: {
                      ...home,
                      invite_code: "987654ABCDEF",
                      created_by: columns.includes("created_by") ? "owner" : null,
                    },
                  }],
          }),
        }) : Promise.resolve({data:[owner]}),
      }),
    };
  });
});

afterEach(() => {
  cleanup();
  client.clear();
});

describe("Droits du foyer", () => {
  it.each(["guest", null])("masque les actions du propriétaire pour %s", (who) => {
    api.me = who;
    show();
    expect(
      screen.queryByRole("button", { name: /Gérer les membres|Retirer|Code/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(home.invite_code)).not.toBeInTheDocument();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it.each(["famille", "gratuit", "solo"])(
    "autorise le retrait par le propriétaire sous le forfait %s",
    async (plan) => {
      show(plan);
      expect(screen.queryByRole("button", { name: "Quitter le foyer" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Code" }));
      expect(screen.getByText(home.invite_code)).toBeInTheDocument();
      confirmRemoval();
      await waitFor(() =>
        expect(api.success).toHaveBeenCalledExactlyOnceWith("Max a été retiré du foyer."),
      );
      expect(mutation.eq).toHaveBeenCalledWith("household_id", "home");
      expect(mutation.eq).toHaveBeenCalledWith("user_id", "guest");
      expect(mutation.select).toHaveBeenCalledWith("user_id");
      expect(screen.queryByText(home.invite_code)).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole("button", { name: "Code" }));
      expect(await screen.findByText("987654ABCDEF")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retirer" })).not.toBeInTheDocument();
      if (plan === "famille") expect(await screen.findByText("Révoquée")).toBeInTheDocument();
      else
        expect(
          screen.queryByRole("button", { name: "Envoyer l’invitation" }),
        ).not.toBeInTheDocument();
    },
  );

  it.each([
    { data: null, error: null },
    { data: { user_id: "owner" }, error: null },
    { data: null, error: { message: "offline" } },
  ])("aucun succès si la suppression n’est pas confirmée %j", async (result) => {
    mutation.maybeSingle.mockResolvedValue(result);
    show();
    confirmRemoval();
    await waitFor(() =>
      expect(api.error).toHaveBeenCalledWith(expect.stringContaining("Retrait non confirmé")),
    );
    expect(api.success).not.toHaveBeenCalled();
  });

  it("n’annonce pas une révocation quand la demande n’a modifié aucune invitation", async () => {
    mutation.maybeSingle.mockResolvedValue({ data: null, error: null });
    show();
    fireEvent.click(screen.getByRole("button", { name: /Gérer les membres/ }));
    fireEvent.click(screen.getByRole("button", { name: "Révoquer" }));
    await waitFor(() =>
      expect(api.error).toHaveBeenCalledWith(expect.stringContaining("Révocation non confirmée")),
    );
    expect(api.success).not.toHaveBeenCalled();
    expect(mutation.eq).toHaveBeenCalledWith("status", "pending");
  });

  it("permet de révoquer sans créer ni renvoyer après la fin de Famille", async () => {
    mutation.maybeSingle.mockResolvedValue({ data: { id: pending.id }, error: null });
    show("gratuit");
    fireEvent.click(screen.getByRole("button", { name: /Gérer les membres/ }));
    expect(
      screen.queryByRole("button", { name: /Renvoyer|Envoyer l’invitation/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Révoquer" }));
    await waitFor(() => expect(api.success).toHaveBeenCalledExactlyOnceWith("Invitation révoquée"));
    expect(api.update).toHaveBeenCalledExactlyOnceWith({ status: "revoked" });
    expect(mutation.eq).toHaveBeenCalledWith("household_id", "home");
    expect(mutation.eq).toHaveBeenCalledWith("id", pending.id);
    await waitFor(() => expect(screen.queryByText(pending.email)).not.toBeInTheDocument());
  });

  it("un invité peut partir, les pièces et l’inventaire sortent du cache", async () => {
    api.me = "guest";
    client.setQueryData(["receipts", "item"], ["preuve.pdf"]);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Quitter le foyer" }));
    const dialog = within(screen.getByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Quitter le foyer" }));
    await waitFor(() => expect(screen.getByText("Partager en famille")).toBeVisible());
    expect(mutation.eq).toHaveBeenCalledWith("user_id", "guest");
    expect(client.getQueryData(["receipts", "item"])).toBeUndefined();
    expect(client.getQueryData(["household"])).toMatchObject({active:null});
    expect(api.success).toHaveBeenCalledWith("Vous avez quitté le foyer.");
  });
});

describe("Adhésion sans transfert des documents personnels", () => {
  function showJoin() {
    api.me = "guest";
    client.setQueryData(["household"], {uid:api.me,choices:[],active:null});
    client.setQueryData(["items"], [{ household_id: null }]);
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
    const join = screen.getByRole("button", { name: "Rejoindre le foyer" });
    expect(join).toBeDisabled();
    expect(screen.getByText(/justificatifs resteront privés/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Rejoindre avec un code"), {
      target: { value: "  abc123  " },
    });
    fireEvent.click(join);
  }

  it("utilise le rattachement sans transfert pour un code", async () => {
    api.rpc.mockResolvedValueOnce({ data: home.id, error: null });
    showJoin();
    await waitFor(() => expect(api.success).toHaveBeenCalledWith("Vous avez rejoint le foyer"));
    expect(chosenHousehold("guest",[{id:"other"},{id:home.id}])).toBe(home.id);
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith("join_household_private", { _code: "ABC123" });
  });

  it("ne se rabat jamais sur le transfert historique avec un ancien serveur", async () => {
    api.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
    showJoin();
    await waitFor(() =>
      expect(api.error).toHaveBeenCalledWith(expect.stringContaining("indisponible")),
    );
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith("join_household_private", { _code: "ABC123" });
    expect(api.success).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "demande un accord avant une adhésion par lien, serveur disponible %s",
    async (ok) => {
      const InvitationPage = Invitation.options.component as ComponentType;
      api.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "guest" } } } });
      api.rpc.mockResolvedValueOnce(
        ok ? { data: home.id, error: null } : { data: null, error: { code: "PGRST202" } },
      );
      render(
        <QueryClientProvider client={client}>
          <InvitationPage />
        </QueryClientProvider>,
      );
      const join = await screen.findByRole("button", { name: "Rejoindre le foyer" });
      expect(api.rpc).not.toHaveBeenCalled();
      expect(screen.getByText("Annuler")).toBeVisible();
      fireEvent.click(join);
      if (ok) {
        await waitFor(() =>
          expect(api.navigate).toHaveBeenCalledWith({ to: "/calendrier", replace: true }),
        );
        expect(chosenHousehold("guest",[{id:"other"},{id:home.id}])).toBe(home.id);
      } else {
        expect(
          await screen.findByText(/partage sécurisé est temporairement indisponible/),
        ).toBeVisible();
        expect(api.navigate).not.toHaveBeenCalled();
      }
      expect(api.rpc).toHaveBeenCalledExactlyOnceWith("accept_household_invitation_private", {
        _token: "invitation-test",
      });
    },
  );

  it("protège le dernier membre restant après une suppression du compte propriétaire", () => {
    api.me = "guest";
    client.setQueryData(["household"], {uid:api.me,choices:[],active:{ ...home, members: [guest] }});
    client.setQueryData(
      ["items"],
      [
        {
          household_id: home.id,
          user_id: guest.user_id,
          purchase_date: "2026-01-15",
          warranty_months: 24,
        },
      ],
    );
    render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/dernier membre/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Quitter le foyer" })).not.toBeInTheDocument();
    expect(api.remove).not.toHaveBeenCalled();
  });
});

describe("Envoi simulé des invitations", () => {
  function prepare() {
    api.insert.mockReturnValue({
      select: () => ({
        single: async () => ({ data: { id: "new-id", token: "new-link" }, error: null }),
      }),
    });
    mutation.maybeSingle
      .mockResolvedValueOnce({ data: { id: pending.id }, error: null })
      .mockResolvedValueOnce({ data: { id: "new-id" }, error: null });
    show();
    fireEvent.click(screen.getByRole("button", { name: /Gérer les membres/ }));
  }
  it("révoque avant de renvoyer et utilise exclusivement le nouveau lien", async () => {
    api.send.mockResolvedValueOnce({ sent: true });
    prepare();
    fireEvent.click(screen.getByRole("button", { name: "Renvoyer" }));
    await waitFor(() => expect(api.success).toHaveBeenCalledOnce());
    expect(api.update).toHaveBeenNthCalledWith(1, { status: "revoked" });
    expect(api.update.mock.invocationCallOrder[0]).toBeLessThan(
      api.insert.mock.invocationCallOrder[0]!,
    );
    expect(api.send).toHaveBeenCalledExactlyOnceWith({
      data: { id: "new-id" },
    });
    expect(api.update).toHaveBeenNthCalledWith(2, { last_sent_at: expect.any(String) });
  });
  it("retire également le nouveau lien si l’envoi échoue", async () => {
    api.send.mockResolvedValueOnce({ sent: false });
    prepare();
    fireEvent.click(screen.getByRole("button", { name: "Renvoyer" }));
    await waitFor(() => expect(api.error).toHaveBeenCalledOnce());
    expect(api.update).toHaveBeenNthCalledWith(2, { status: "revoked" });
    expect(mutation.eq).toHaveBeenCalledWith("id", "new-id");
    expect(api.success).not.toHaveBeenCalled();
  });
  it("n’envoie rien si l’ancienne invitation vient d’être acceptée", async () => {
    prepare();
    mutation.maybeSingle.mockReset().mockResolvedValue({ data: null, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Renvoyer" }));
    await waitFor(() => expect(api.error).toHaveBeenCalledOnce());
    expect(api.send).not.toHaveBeenCalled();
    expect(api.insert).not.toHaveBeenCalled();
  });
});
