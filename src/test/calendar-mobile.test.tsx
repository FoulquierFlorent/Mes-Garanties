import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WARRANTY_LEGEND } from "@/components/WarrantyMarker";
import { Route } from "@/routes/_authenticated/calendrier";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({ options }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/routes/_authenticated/carnet", () => ({ maintenanceQuery: { queryKey: ["maintenance"] } }));
vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useSuspenseQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "items" ? [
      {
        id: "1", name: "Réfrigérateur combiné", purchase_date: "2024-12-28", alerts: [], warranty_months: 24,
        store_warranty_years: 2, brand_warranty_years: 2, constructor_warranty_years: 2,
        extension_warranty_years: 2, repair_warranty_years: 2,
      },
      { id: "2", name: "Lampe", purchase_date: "2025-12-28", alerts: [], warranty_months: 24 },
    ] : [{ id: "3", item_id: "1", title: "Nettoyer le filtre", next_date: "2026-12-28" }],
  }),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("conserve les six garanties, le rappel et l’entretien d’un même jour, même après filtrage", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  const Calendar = Route.options.component as ComponentType;
  render(<Calendar />);
  const day = screen.getByRole("button", { name: /28 décembre 2026, 8 événement/ });
  expect(day).toHaveClass("h-auto", "min-h-24");
  expect(within(day).getByLabelText("Alertes").closest(".absolute")).toBeNull();
  expect(within(day).getByTitle(/Nettoyer le filtre/)).toBeInTheDocument();
  for (const { label } of WARRANTY_LEGEND) {
    expect(within(day).getByTitle(`Réfrigérateur combiné · ${label}`)).toBeInTheDocument();
  }
  fireEvent.click(day);
  expect(day).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/Réfrigérateur combiné — Nettoyer le filtre/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Alertes" }));
  expect(within(day).queryByLabelText("Alertes")).toBeNull();
  expect(day).toHaveAccessibleName(/7 événement/);
  fireEvent.click(screen.getByRole("checkbox", { name: "Entretiens" }));
  expect(within(day).queryByTitle(/Nettoyer le filtre/)).toBeNull();
  expect(day).toHaveAccessibleName(/6 événement/);
});
