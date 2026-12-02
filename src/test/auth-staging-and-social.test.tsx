import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STAGING_ORIGIN } from "@/lib/staging-oauth-policy";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  isStaging: vi.fn(() => false),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: React.ComponentType }) => ({ options: opts }),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));
vi.mock("@/lib/staging-oauth-policy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/staging-oauth-policy")>();
  return { ...actual, isStagingOrigin: () => mocks.isStaging() };
});

import { Route } from "@/routes/auth";

const AuthPage = (Route as unknown as { options: { component: React.ComponentType } }).options.component;

describe("page de connexion : boutons français Apple/Google, absence de Lovable et protection staging", () => {
  afterEach(() => {
    cleanup();
    mocks.isStaging.mockReturnValue(false);
  });

  it("affiche Continuer avec Apple et Continuer avec Google avec logos SVG, sans bouton Lovable", async () => {
    mocks.isStaging.mockReturnValue(false);
    render(<AuthPage />);
    const apple = await screen.findByRole("button", { name: "Continuer avec Apple" });
    const google = screen.getByRole("button", { name: "Continuer avec Google" });
    expect(apple.querySelector("svg")).not.toBeNull();
    expect(google.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /lovable/i })).toBeNull();
  });

  it("masque la connexion sociale en préproduction tant qu'elle n'est pas activée", async () => {
    mocks.isStaging.mockReturnValue(true);
    render(<AuthPage />);
    await waitFor(() => expect(screen.getByRole("note").textContent).toContain("préproduction"));
    expect(screen.queryByRole("button", { name: "Continuer avec Apple" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Continuer avec Google" })).toBeNull();
    expect(STAGING_ORIGIN).toMatch(/^https:\/\//);
  });
});