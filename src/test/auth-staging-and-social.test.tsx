import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STAGING_ORIGIN } from "@/lib/staging-oauth-policy";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null as null | { user: { id: string } } } })),
  onAuthStateChange: vi.fn((_listener: (event: string, session: object) => void) => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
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

const AuthPage = (Route as unknown as { options: { component: React.ComponentType } }).options
  .component;

describe("page de connexion : boutons français Apple/Google, absence de Lovable et protection staging", () => {
  afterEach(() => {
    cleanup();
    mocks.isStaging.mockReturnValue(false);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("conserve la saisie et remasque le champ au passage à l’inscription", () => {
    render(<AuthPage />);
    const password = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    const submit = vi.fn();
    password.form!.addEventListener("submit", submit);
    expect(password.type).toBe("password");
    fireEvent.change(password, { target: { value: "exemple-test" } });
    fireEvent.click(screen.getByRole("button", { name: "Afficher le mot de passe" }));
    expect(password.type).toBe("text");
    expect(password.value).toBe("exemple-test");
    fireEvent.click(screen.getByRole("button", { name: "Masquer le mot de passe" }));
    expect(password.type).toBe("password");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Afficher le mot de passe" }));
    fireEvent.click(screen.getByRole("button", { name: "Pas de compte ? S'inscrire" }));
    const signup = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    expect(signup.type).toBe("password");
    expect(signup.autocomplete).toBe("new-password");
    fireEvent.click(screen.getByRole("button", { name: "Afficher le mot de passe" }));
    expect(signup.type).toBe("text");
  });

  it("commande séparément les deux champs de réinitialisation", () => {
    render(<AuthPage />);
    const [notify] = mocks.onAuthStateChange.mock.lastCall!;
    act(() => notify("PASSWORD_RECOVERY", {}));
    const password = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    const confirmation = screen.getByLabelText("Confirmer le mot de passe") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(confirmation.type).toBe("password");
    fireEvent.click(
      screen.getByRole("button", { name: "Afficher la confirmation du mot de passe" }),
    );
    expect(confirmation.type).toBe("text");
    expect(password.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Afficher le mot de passe" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Masquer la confirmation du mot de passe" }),
    );
    expect(password.type).toBe("text");
    expect(confirmation.type).toBe("password");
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

  it.each([
    [false, true],
    [true, false],
    [true, true],
    [false, false],
  ])(
    "iOS de test suit la disponibilité du serveur (Apple %s, Google %s)",
    async (apple, google) => {
      mocks.isStaging.mockReturnValue(true);
      vi.stubGlobal("Capacitor", { isNativePlatform: () => true, getPlatform: () => "ios" });
      vi.stubEnv("VITE_STAGING_OAUTH_ENABLED", "true");
      vi.stubEnv("VITE_SUPABASE_URL", "https://suavbysbjsrfjwwolrnt.supabase.co");
      vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fictitious");
      const settings = vi.fn(async () => Response.json({ external: { apple, google } }));
      vi.stubGlobal("fetch", settings);
      await act(async () => {
        render(<AuthPage />);
      });
      expect(settings).toHaveBeenCalledOnce();
      expect(!!screen.queryByRole("button", { name: "Continuer avec Apple" })).toBe(apple);
      expect(!!screen.queryByRole("button", { name: "Continuer avec Google" })).toBe(google);
      fireEvent.click(screen.getByText("Mot de passe oublié ?"));
      expect(screen.getByRole("note").textContent).toContain("mesgaranties.com");
      expect(screen.queryByRole("button", { name: /Continuer avec/ })).toBeNull();
    },
  );
});

describe("retour de session en préproduction", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
    mocks.isStaging.mockReturnValue(false);
  });
  it.each(["normal", "recovery", "logout", "different", "forgot"])(
    "refresh: %s",
    async (scenario) => {
      vi.useFakeTimers();
      mocks.navigate.mockClear();
      mocks.isStaging.mockReturnValue(true);
      const session = { user: { id: "fixture" } };
      render(<AuthPage />);
      const [notify] = mocks.onAuthStateChange.mock.lastCall!;
      if (scenario === "forgot") fireEvent.click(screen.getByText("Mot de passe oublié ?"));
      if (scenario === "recovery") act(() => notify("PASSWORD_RECOVERY", session));
      if (scenario === "normal" || scenario === "different") {
        mocks.getSession.mockResolvedValueOnce({
          data: { session: scenario === "normal" ? session : { user: { id: "another" } } },
        });
      }
      await act(async () => {
        notify("TOKEN_REFRESHED", session);
        if (scenario === "logout") notify("SIGNED_OUT", {});
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(mocks.navigate).toHaveBeenCalledTimes(scenario === "normal" ? 1 : 0);
    },
  );
});
