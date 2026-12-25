import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType, ReactNode } from "react";
import { Route } from "@/routes/_authenticated/carnet";
import { todayISO } from "@/lib/items";

const api = vi.hoisted(() => ({
  entries: [] as object[],
  rpc: vi.fn(),
  from: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: api.rpc, from: api.from } }));
vi.mock("sonner", () => ({ toast: { success: api.success, error: api.error } }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => ({}) }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useQueryClient: () => ({ invalidateQueries: api.invalidate }),
  useSuspenseQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "items" ? [{ id: "i", name: "Réfrigérateur", category: "Cuisine" }] : api.entries,
  }),
}));

const Page = Route.options.component as ComponentType;
const linked = {
  id: "e", item_id: "i", title: "Nettoyer le filtre", kind: "courant",
  done_date: "2026-03-20", next_date: "2026-12-28", frequency_months: 2,
  amount: 25, notes: "Filtre remplacé",
};
const done = () => screen.getByRole("button", { name: "Marquer comme effectué" });
const q = {
  update: vi.fn().mockReturnThis(),
  delete: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.entries = [linked];
  api.from.mockReturnValue(q);
  api.rpc.mockResolvedValue({ data: true, error: null });
  q.maybeSingle.mockResolvedValue({ data: { id: "e" }, error: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Historique des interventions", () => {
  it("sépare le rappel et le compte rendu et ne propose qu’une validation atomique", async () => {
    render(<Page />);
    expect(screen.getAllByText(/20 mars 2026/)).toHaveLength(1);
    expect(screen.getAllByText(/28 décembre 2026/)).toHaveLength(1);
    expect(screen.getAllByText("Filtre remplacé")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Supprimer" })).not.toBeInTheDocument();
    fireEvent.click(done());
    expect(done()).toBeDisabled();
    fireEvent.click(done());
    await waitFor(() => expect(api.success).toHaveBeenCalledOnce());
    expect(api.rpc).toHaveBeenCalledExactlyOnceWith("complete_maintenance_entry", {
      _id: "e", _expected_done: linked.done_date, _expected_next: linked.next_date,
      _done: todayISO(), _repeat: true,
    });
    expect(api.from).not.toHaveBeenCalled();
    expect(api.invalidate).toHaveBeenCalledWith({ queryKey: ["maintenance"] });
  });

  it("valide aussi un rappel seul, sans créer de répétition", async () => {
    api.entries = [{ ...linked, done_date: null, frequency_months: null }];
    render(<Page />);
    fireEvent.click(done());
    await waitFor(() => expect(api.success).toHaveBeenCalledOnce());
    expect(api.rpc).toHaveBeenCalledWith("complete_maintenance_entry",
      expect.objectContaining({ _expected_done: null, _repeat: false }));
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it.each([{ data: false }, { data: null, error: { code: "PGRST202" } }])(
    "ne réécrit jamais la date si le serveur refuse ou si la procédure est absente", async (result) => {
      api.rpc.mockResolvedValueOnce(result);
      render(<Page />);
      fireEvent.click(done());
      await waitFor(() => expect(api.error).toHaveBeenCalledOnce());
      expect(api.success).not.toHaveBeenCalled();
      expect(api.from).not.toHaveBeenCalled();
      expect(api.invalidate).toHaveBeenCalledOnce();
    },
  );

  it("annule seulement le rappel attaché à une intervention passée", async () => {
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Annuler le rappel" }));
    await waitFor(() => expect(api.success).toHaveBeenCalledOnce());
    expect(q.update).toHaveBeenCalledExactlyOnceWith({ next_date: null });
    expect(q.eq).toHaveBeenCalledWith("next_date", linked.next_date);
    expect(q.eq).toHaveBeenCalledWith("done_date", linked.done_date);
    expect(q.delete).not.toHaveBeenCalled();
  });

  it("refuse de supprimer un rappel déjà effectué sur un autre appareil", async () => {
    api.entries = [{ ...linked, done_date: null }];
    q.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(api.error).toHaveBeenCalledOnce());
    expect(q.is).toHaveBeenCalledWith("done_date", null);
    expect(q.eq).toHaveBeenCalledWith("next_date", linked.next_date);
    expect(api.success).not.toHaveBeenCalled();
  });
});
