import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppleTerms } from "@/routes/cgv";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
afterEach(cleanup);

it("donne les six prix France et les modalités de sortie avant souscription", () => {
  render(<AppleTerms />);
  const list = screen.getByRole("list");
  expect(list).toHaveTextContent("Solo — 2,99 € par mois ou 24,99 € par an");
  expect(list).toHaveTextContent("Famille — 4,99 € par mois ou 44,99 € par an");
  expect(list).toHaveTextContent("Titane Pro — 9,99 € par mois ou 99,99 € par an");
  expect(screen.getByRole("link", { name: /formulaire de rétractation/ })).toHaveAttribute("href","https://www.apple.com/legal/internet-services/itunes/fr/rightofwithdrawal-fr.pdf");
  expect(screen.getByRole("link", { name: /résilier mon abonnement/ })).toHaveAttribute("href","https://apps.apple.com/account/subscriptions");
  expect(screen.getByRole("main")).toHaveTextContent("Garantie légale du service numérique fourni en continu");
});
