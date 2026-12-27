import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STAGING_ORIGIN } from "@/lib/staging-oauth-policy";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  getUser: vi.fn(async () => ({
    data: { user: { id: "fixture" } as { id: string } | null },
    error: null as Error | null,
  })),
  getSession: vi.fn(async () => ({
    data: { session: null as null | { user: { id: string } } },
  })),
  onAuthStateChange: vi.fn(
    (_listener: (event: string, session: object) => void) => ({
      data: { subscription: { unsubscribe: vi.fn() } },
    }),
  ),
  isStaging: vi.fn(() => false),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: React.ComponentType }) => ({
    options: opts,
  }),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      getUser: mocks.getUser,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));
vi.mock("@/lib/staging-oauth-policy", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/staging-oauth-policy")>();
  return { ...actual, isStagingOrigin: () => mocks.isStaging() };
});

import { Route } from "@/routes/auth";

const AuthPage = (
  Route as unknown as { options: { component: React.ComponentType } }
).options.component;

describe("page de connexion : boutons français Apple/Google, absence de Lovable et protection staging", () => {
  afterEach(() => {
    cleanup();
    mocks.isStaging.mockReturnValue(false);
  });

  it("conserve la saisie et remasque le champ au passage à l’inscription", () => {
    render(<AuthPage />);
    const password = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    const submit = vi.fn();
    password.form!.addEventListener("submit", submit);
    expect(password.type).toBe("password");
    fireEvent.change(password, { target: { value: "exemple-test" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Afficher le mot de passe" }),
    );
    expect(password.type).toBe("text");
    expect(password.value).toBe("exemple-test");
    fireEvent.click(
      screen.getByRole("button", { name: "Masquer le mot de passe" }),
    );
    expect(password.type).toBe("password");
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Afficher le mot de passe" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Pas de compte ? S'inscrire" }),
    );
    const signup = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    expect(signup.type).toBe("password");
    expect(signup.autocomplete).toBe("new-password");
    fireEvent.click(
      screen.getByRole("button", { name: "Afficher le mot de passe" }),
    );
    expect(signup.type).toBe("text");
  });

  it("commande séparément les deux champs de réinitialisation", () => {
    render(<AuthPage />);
    const [notify] = mocks.onAuthStateChange.mock.lastCall!;
    act(() => notify("PASSWORD_RECOVERY", {}));
    const password = screen.getByLabelText("Mot de passe") as HTMLInputElement;
    const confirmation = screen.getByLabelText(
      "Confirmer le mot de passe",
    ) as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(confirmation.type).toBe("password");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Afficher la confirmation du mot de passe",
      }),
    );
    expect(confirmation.type).toBe("text");
    expect(password.type).toBe("password");
    fireEvent.click(
      screen.getByRole("button", { name: "Afficher le mot de passe" }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Masquer la confirmation du mot de passe",
      }),
    );
    expect(password.type).toBe("text");
    expect(confirmation.type).toBe("password");
  });

  it("affiche Continuer avec Apple et Continuer avec Google avec logos SVG, sans bouton Lovable", async () => {
    mocks.isStaging.mockReturnValue(false);
    render(<AuthPage />);
    const apple = await screen.findByRole("button", {
      name: "Continuer avec Apple",
    });
    const google = screen.getByRole("button", {
      name: "Continuer avec Google",
    });
    expect(apple.querySelector("svg")).not.toBeNull();
    expect(google.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /lovable/i })).toBeNull();
  });

  it("masque la connexion sociale en préproduction tant qu'elle n'est pas activée", async () => {
    mocks.isStaging.mockReturnValue(true);
    render(<AuthPage />);
    await waitFor(() =>
      expect(screen.getByRole("note").textContent).toContain("préproduction"),
    );
    expect(
      screen.queryByRole("button", { name: "Continuer avec Apple" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Continuer avec Google" }),
    ).toBeNull();
    expect(STAGING_ORIGIN).toMatch(/^https:\/\//);
  });
});
describe("retour de session en production", () => {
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
      mocks.isStaging.mockReturnValue(false);
      const session = { user: { id: "fixture" } };
      render(<AuthPage />);
      const [notify] = mocks.onAuthStateChange.mock.lastCall!;
      if (scenario === "forgot")
        fireEvent.click(screen.getByText("Mot de passe oublié ?"));
      if (scenario === "recovery")
        act(() => notify("PASSWORD_RECOVERY", session));
      if (scenario === "normal" || scenario === "different") {
        mocks.getSession.mockResolvedValueOnce({
          data: {
            session:
              scenario === "normal" ? session : { user: { id: "another" } },
          },
        });
      }
      await act(async () => {
        notify("TOKEN_REFRESHED", session);
        if (scenario === "logout") notify("SIGNED_OUT", {});
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(mocks.navigate).toHaveBeenCalledTimes(
        scenario === "normal" ? 1 : 0,
      );
    },
  );
});
it("ignore une session initiale reçue après une déconnexion", async () => {
  mocks.navigate.mockClear();
  const stale = { user: { id: "fixture" } };
  mocks.getSession.mockResolvedValueOnce({ data: { session: stale } });
  render(<AuthPage />);
  const [notify] = mocks.onAuthStateChange.mock.lastCall!;
  await act(async () => {
    notify("SIGNED_OUT", {});
  });
  expect(mocks.navigate).not.toHaveBeenCalled();
  cleanup();
});

describe("reprise depuis une session enregistrée", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });
  it.each(["fixture", "autre", null])("vérifie l’identité %s", async (id) => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "fixture" } } } });
    mocks.getUser.mockResolvedValueOnce({
      data: { user: id ? { id } : null },
      error: id ? null : new Error("expired"),
    });
    await act(async () => {
      render(<AuthPage />);
    });
    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(mocks.navigate).toHaveBeenCalledTimes(id === "fixture" ? 1 : 0);
  });
  it("ignore une validation tardive après la déconnexion", async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: { user: { id: "fixture" } } } });
    let release!: () => void;
    mocks.getUser.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { data: { user: { id: "fixture" } }, error: null };
    });
    await act(async () => {
      render(<AuthPage />);
    });
    await act(async () => {
      mocks.onAuthStateChange.mock.lastCall![0]("SIGNED_OUT", {});
      release();
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});
