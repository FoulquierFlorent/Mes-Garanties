import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutButton } from "@/components/SignOutButton";

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  getSession: vi.fn(),
  cancel: vi.fn(),
  clear: vi.fn(),
  signOut: vi.fn(),
  navigate: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ cancelQueries: mocks.cancel, clear: mocks.clear }),
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: mocks.signOut, getSession: mocks.getSession } },
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, info: mocks.info } }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.cancel.mockResolvedValue(undefined);
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.navigate.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("confirmed account sign-out", () => {
  it("does not close the session when confirmation is cancelled", () => {
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(mocks.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("only ends the session after cancelling and clearing cached queries, then replaces history with /auth", async () => {
    const calls: string[] = [];
    mocks.cancel.mockImplementation(async () => {
      calls.push("cancel");
    });
    mocks.clear.mockImplementation(() => {
      calls.push("clear");
    });
    mocks.signOut.mockImplementation(async () => {
      calls.push("signOut");
      return { error: null };
    });
    mocks.navigate.mockImplementation(async () => {
      calls.push("navigate");
    });
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    fireEvent.click(
      screen
        .getByRole("alertdialog")
        .querySelector("button:last-child") as HTMLButtonElement,
    );
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: "/auth",
        replace: true,
      }),
    );
    expect(calls).toEqual(["cancel", "clear", "signOut", "navigate"]);
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("keeps the confirmation open and does not redirect when sign-out fails", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("offline") });
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    fireEvent.click(
      screen
        .getByRole("alertdialog")
        .querySelector("button:last-child") as HTMLButtonElement,
    );
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
it.each(["removed", "active", "unknown"])(
  "offline local sign-out: %s",
  async (state) => {
    mocks.signOut.mockResolvedValue({ error: new Error("offline") });
    mocks.getSession.mockResolvedValue({
      data: { session: state === "active" ? {} : null },
      error: state === "unknown",
    });
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    fireEvent.click(
      screen
        .getByRole("alertdialog")
        .querySelector("button:last-child") as HTMLButtonElement,
    );
    await waitFor(() =>
      expect(
        state === "removed" ? mocks.navigate : mocks.error,
      ).toHaveBeenCalledOnce(),
    );
    expect(mocks.info).toHaveBeenCalledTimes(state === "removed" ? 1 : 0);
    expect(mocks.navigate).toHaveBeenCalledTimes(state === "removed" ? 1 : 0);
  },
);
