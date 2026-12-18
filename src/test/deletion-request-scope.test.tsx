import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/suppression-compte";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/support.functions", () => ({ sendSupportRequest: send }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { email: "fixture@example.invalid" } } },
      }),
    },
  },
}));
vi.mock("@/components/DeleteAccount", () => ({
  DeleteAccount: () => <button>Action immédiate du compte</button>,
}));

const currentPath = "/suppression-compte";
const partial = () => screen.getByRole("radio", { name: /Supprimer uniquement/ });
const account = () => screen.getByRole("radio", { name: /Supprimer définitivement/ });
const submit = () => screen.getByRole("button", { name: /Envoyer ma demande/ });
const confirm = () => screen.getByRole("checkbox");

async function visit() {
  const root = createRootRoute();
  const getParentRoute = () => root;
  const routeTree = root.addChildren([
    createRoute({ getParentRoute, path: currentPath, component: Route.options.component! }),
    ...["/app", "/carnet"].map((path) =>
      createRoute({ getParentRoute, path, component: () => <p>Page liée</p> }),
    ),
  ]);
  const history = createMemoryHistory({ initialEntries: [currentPath] });
  const router = createRouter({ routeTree, history, defaultPendingMs: 0 });
  render(<RouterProvider router={router} />);
  await screen.findByRole("radiogroup");
  return history;
}

function checkNeutral() {
  expect(account()).toHaveAttribute("aria-checked", "false");
  expect(partial()).toHaveAttribute("aria-checked", "false");
  expect(screen.queryByRole("button", { name: /Envoyer ma demande|Action immédiate/ })).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Choisissez le type de suppression");
  expect(document.getElementById("retirer-acces-apple")).toBeTruthy();
}

function fillContact() {
  fireEvent.change(screen.getByLabelText("Nom ou prénom"), { target: { value: "Camille" } });
  fireEvent.change(screen.getByLabelText("Adresse e-mail du compte concerné"), {
    target: { value: "fixture@example.invalid" },
  });
}

beforeEach(() => {
  send.mockReset().mockResolvedValue({ sent: true });
});
afterEach(cleanup);

it.each(["Mes objets", "Carnet d’entretien"])(
  "le retour depuis %s ne transforme pas un effacement partiel en fermeture du compte",
  async (label) => {
    const history = await visit();
    checkNeutral();
    fireEvent.click(partial());
    fireEvent.click(confirm());
    fireEvent.click(screen.getByRole("link", { name: label }));
    await screen.findByText("Page liée");
    await act(async () => history.back());
    await screen.findByRole("radiogroup");
    checkNeutral();
    fireEvent.click(partial());
    expect(confirm()).not.toBeChecked();
    expect(screen.getByLabelText(/Données à supprimer/)).toBeRequired();
    expect(send).not.toHaveBeenCalled();
  },
);

it("réinitialise également le choix après restauration du cache de navigation", async () => {
  await visit();
  fireEvent.click(account());
  fireEvent.click(confirm());
  expect(screen.getByText("Action immédiate du compte")).toBeInTheDocument();
  act(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  checkNeutral();
  expect(send).not.toHaveBeenCalled();
});

it("exige un détail explicite et une confirmation du maintien du compte", async () => {
  await visit();
  fireEvent.click(partial());
  fillContact();
  const note = screen.getByLabelText(/Données à supprimer/);
  expect(submit()).toBeDisabled();
  fireEvent.submit(submit().closest("form")!);
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(note, { target: { value: "   aa  " } });
  fireEvent.click(screen.getByRole("checkbox", { name: /garder mon compte/ }));
  fireEvent.click(submit());
  expect(screen.getByRole("alert")).toHaveTextContent("Précisez");
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(note, { target: { value: "Les trois photos du vélo" } });
  fireEvent.click(submit());
  await screen.findByText("Demande bien enregistrée");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0].data.subject).toBe("Demande de suppression partielle de données");
  expect(send.mock.calls[0]![0].data.message).toContain("compte conservé");
  expect(send.mock.calls[0]![0].data.message).toContain("Les trois photos du vélo");
});

it("ne réutilise ni la confirmation ni le détail partiels pour une demande de suppression de compte", async () => {
  await visit();
  fireEvent.click(partial());
  fillContact();
  fireEvent.change(screen.getByLabelText(/Données à supprimer/), {
    target: { value: "Factures du vélo" },
  });
  fireEvent.click(confirm());
  fireEvent.click(account());
  expect(screen.getByLabelText(/Précisions/)).toHaveValue("");
  expect(submit()).toBeDisabled();
  expect(confirm()).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name: /suppression définitive/ }));
  fireEvent.click(submit());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]![0].data.subject).toBe("Demande de suppression de compte");
  expect(send.mock.calls[0]![0].data.message).not.toContain("Factures du vélo");
  await screen.findByText("Demande bien enregistrée");
});

it("gèle le choix pendant l’envoi et redemande une confirmation en cas de refus du serveur", async () => {
  let finish!: (value: { sent: boolean; error: string }) => void;
  send.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await visit();
  fireEvent.click(account());
  fillContact();
  fireEvent.click(confirm());
  fireEvent.click(submit());
  expect(partial()).toBeDisabled();
  expect(account()).toBeDisabled();
  expect(confirm()).toBeDisabled();
  finish({ sent: false, error: "Envoi refusé." });
  expect(await screen.findByRole("alert")).toHaveTextContent("Envoi refusé.");
  expect(confirm()).not.toBeChecked();
  expect(submit()).toBeDisabled();
});
