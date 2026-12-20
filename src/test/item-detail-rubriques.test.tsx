import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useSuspenseQuery: (opts:{queryKey:string[]}) => opts.queryKey[0]==="household" ? {data:{active:null,choices:[],uid:"u1"}} : ({
    data: [
      {
        household_id:null, id: "shared-item",
        name: "Lave-linge",
        category: "Électroménager",
        purchase_date: "2025-01-15",
        warranty_months: 24,
        return_status: "none",
      },
    ],
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [] }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({ options, useParams: () => ({ id: "shared-item" }) }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/Receipts", () => ({ Receipts: () => <p>Factures et tickets</p> }));
vi.mock("@/components/ReceiptSummary", () => ({ ReceiptSummary: () => <p>Résumé du ticket</p> }));
vi.mock("@/components/ItemPhotos", () => ({ ItemPhotos: () => null, PhotoPicker: () => null }));
const { updateIdentity, identityEq } = vi.hoisted(() => {
  const identityEq = vi.fn(() => ({ select: () => ({ single: async () => ({ data: { id: "shared-item" }, error: null }) }) }));
  return { updateIdentity: vi.fn(() => ({ eq: identityEq })), identityEq };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ update: updateIdentity }) },
}));
import { Route } from "@/routes/_authenticated/objet.$id";

function pageText() {
  return (document.body.textContent ?? "");
}

describe("fiche objet allégée", () => {
  afterEach(cleanup);

  it("garde l'essentiel visible et range justificatifs et démarches hors de vue", () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);

    expect(screen.getByRole("heading", { name: "Garanties" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Informations de l’objet/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Modifier le nom et la catégorie/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Identité de l’objet" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Achat" })).toBeVisible();
    expect(screen.getByText("Date d’achat",{exact:true}).parentElement!).toHaveTextContent("15 janvier 2025");
    expect(screen.getByRole("heading", { name: "Descriptif de l’objet" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Prix d’achat" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Modifier les durées/ }));
    const rows = Array.from(document.querySelectorAll("p")).map((p) => p.textContent);
    expect(rows).toContain("Garantie légale de conformité · 2 ans · jusqu’au 15 janvier 2027");

    expect(pageText()).not.toContain("Factures et tickets");
    expect(pageText()).not.toContain("Lettre de demande de remplacement");
    expect(pageText()).not.toContain("Suivi du retour");
  });

  it("modifie la catégorie du même objet sans toucher aux garanties ou justificatifs", async () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Modifier : Identité de l’objet" }));
    fireEvent.click(screen.getByRole("button", { name: /Électroménager Changer/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cuisine" }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(updateIdentity).toHaveBeenCalledWith({ name: "Lave-linge", category: "Cuisine", brand: "", store: "" }));
    expect(identityEq).toHaveBeenCalledWith("id", "shared-item");
  });

  it("annule les modifications et rouvre les valeurs enregistrées", () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Modifier : Identité de l’objet" }));
    const name=screen.getByLabelText("Nom de l’objet");
    expect(name).toHaveAttribute("maxlength","50");
    fireEvent.change(name,{target:{value:"Nom temporaire"}});
    fireEvent.click(screen.getByRole("button",{name:"Annuler"}));
    expect(screen.getByRole("heading",{name:"Lave-linge"})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Modifier : Identité de l’objet"}));
    expect(screen.getByLabelText("Nom de l’objet")).toHaveValue("Lave-linge");
  });

  it("montre les factures et le résumé quand on ouvre la rubrique", () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: /Factures, tickets et résumé/ }));

    expect(screen.getByText("Factures et tickets")).toBeInTheDocument();
    expect(screen.getByText("Résumé du ticket")).toBeInTheDocument();
  });

  it("montre la lettre et le signalement quand on ouvre les démarches", () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: "Signaler un problème" }));

    expect(screen.getByText("Lettre de demande de remplacement")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dysfonctionnement" })).toBeInTheDocument();
  });

  it("referme une rubrique déjà ouverte", () => {
    const Page = Route.options.component as ComponentType;
    render(<Page />);

    const trigger = screen.getByRole("button", { name: /Factures, tickets et résumé/ });
    fireEvent.click(trigger);
    expect(screen.getByText("Factures et tickets")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.queryByText("Factures et tickets")).toBeNull();
  });
});
