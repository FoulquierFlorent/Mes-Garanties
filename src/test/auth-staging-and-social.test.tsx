import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STAGING_ORIGIN } from "@/lib/staging-oauth-policy";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  oauth: vi.fn(),
  open: vi.fn(),
  getSession: vi.fn(async () => ({ data: { session: null } })),
  onAuthStateChange: vi.fn((_listener: (event: string, session: object) => void) => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
  isStaging: vi.fn(() => false),
}));

vi.mock("@/lib/mobile-auth", () => ({ signInWithOAuthProvider: mocks.oauth }));
vi.mock("@capacitor/browser", () => ({ Browser: { open: mocks.open } }));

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

describe("Connexion Apple et Google, reprise Lovable et isolation de la préproduction", () => {
  afterEach(() => {
    cleanup();
    mocks.open.mockReset();
    mocks.oauth.mockReset();
    mocks.navigate.mockClear();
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

  it("réserve la reprise Lovable aux comptes existants sur Paris et hors récupération", async () => {
    vi.stubEnv("VITE_MG_PARIS_SIGNUPS", "true");
    vi.stubGlobal("location", new URL("https://mesgaranties.com/auth"));
    vi.stubEnv("VITE_SUPABASE_URL", "https://cohfcprkwiszcenxzalg.supabase.co");
    vi.stubEnv("VITE_MG_PARIS_AUTH", "true");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fictif");
    render(<AuthPage />);
    expect(
      await screen.findByRole("button", { name: /retrouver mon compte avec lovable/i }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /pas de compte/i }));
    expect(screen.queryByRole("button", { name: /lovable/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /retour à la connexion/i }));
    fireEvent.click(screen.getByRole("button", { name: /mot de passe oublié/i }));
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

  function parisClient(platform: "ios" | "web" | "android") {
    vi.stubGlobal("location", new URL("https://mesgaranties.com/auth"));
    vi.stubGlobal("Capacitor", {
      isNativePlatform: () => platform !== "web",
      getPlatform: () => platform,
    });
    vi.stubEnv("VITE_SUPABASE_URL", "https://cohfcprkwiszcenxzalg.supabase.co");
    vi.stubEnv("VITE_MG_PARIS_AUTH", "true");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fictif");
    render(<AuthPage />);
  }
  const choose = "Choisir mon compte Lovable";
  const resume = "Retrouver mon compte avec Lovable";
  it("respecte les réglages de la cible Paris et laisse la récupération accessible", async () => {
    parisClient("ios");
    expect(await screen.findByText(resume)).toBeVisible();
    expect(screen.queryByText("Continuer avec Google")).toBeNull();
    expect(screen.queryByText(/pas de compte/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /mot de passe oublié/i }));
    fireEvent.click(screen.getByRole("button", { name: /retour à la connexion/i }));
    expect(screen.getByText(resume)).toBeVisible();
  });
  it("ne confond pas l'activation de Google et celle de l’inscription", async () => {
    vi.stubEnv("VITE_MG_PARIS_GOOGLE", "true");
    parisClient("web");
    expect(await screen.findByText("Continuer avec Google")).toBeVisible();
    expect(screen.queryByText(/pas de compte/i)).toBeNull();
  });
  it.each([{ cancelled: true }, { error: new Error("refus fictif") }])(
    "permet le choix sur iOS après une interruption Lovable sans connexion automatique (%o)",
    async (result) => {
      mocks.oauth.mockResolvedValueOnce(result).mockResolvedValueOnce({ redirected: false });
      parisClient("ios");
      const login = await screen.findByRole("button", { name: resume });
      expect(screen.queryByText(choose)).toBeNull();
      fireEvent.click(login);
      fireEvent.click(await screen.findByRole("button", { name: choose }));
      await screen.findByText(/De retour ici/);
      expect(mocks.open).toHaveBeenCalledExactlyOnceWith({
        url: "https://lovable.dev/",
        presentationStyle: "fullscreen",
      });
      expect(mocks.oauth).toHaveBeenCalledExactlyOnceWith("lovable");
      expect(mocks.navigate).not.toHaveBeenCalled();
      fireEvent.click(login);
      await waitFor(() =>
        expect(mocks.navigate).toHaveBeenCalledWith({ to: "/calendrier", replace: true }),
      );
      expect(screen.queryByText(choose)).toBeNull();
    },
  );
  it("propose un retour manuel si le navigateur iOS ne s’ouvre pas", async () => {
    mocks.oauth.mockRejectedValueOnce(new Error("interruption"));
    mocks.open.mockRejectedValueOnce(new Error("échec"));
    parisClient("ios");
    fireEvent.click(await screen.findByRole("button", { name: resume }));
    fireEvent.click(await screen.findByRole("button", { name: choose }));
    await screen.findByText(/dans Safari/);
    expect(screen.getByRole("button", { name: resume })).toBeEnabled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /mot de passe oublié/i }));
    expect(screen.queryByText(choose)).toBeNull();
  });
  it.each(["web", "ios"] as const)(
    "aucun choix Lovable après un refus Apple sur %s",
    async (platform) => {
      mocks.oauth.mockResolvedValueOnce({ error: new Error("refus") });
      parisClient(platform);
      const apple = await screen.findByRole("button", { name: "Continuer avec Apple" });
      fireEvent.click(apple);
      await waitFor(() => expect(apple).toBeEnabled());
      expect(mocks.oauth).toHaveBeenCalledExactlyOnceWith("apple");
      expect(mocks.open).not.toHaveBeenCalled();
      expect(screen.queryByText(choose)).toBeNull();
    },
  );
  it("ne propose pas le parcours iOS aux utilisateurs Android de Paris", async () => {
    parisClient("android");
    expect(screen.queryByText(resume)).toBeNull();
    expect(screen.queryByText(choose)).toBeNull();
    expect(screen.getByRole("button", { name: "Se connecter" })).toBeEnabled();
  });
});
