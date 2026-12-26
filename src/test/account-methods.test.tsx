import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { AccountMethods } from "@/components/AccountMethods";
const auth = vi.hoisted(() => ({
  getUser: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
const user = {
  id: "test",
  email: "test@example.invalid",
  email_confirmed_at: "2026-01-01",
  identities: ["email", "apple", "google"].map((provider) => ({
    provider,
    user_id: "test",
  })),
};
beforeEach(() => {
  auth.getUser.mockResolvedValue({ data: { user } });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("reads both providers without sending mail", async () => {
  render(<AccountMethods ownerId="test" />);
  expect(await screen.findAllByText("Associé")).toHaveLength(2);
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
});
it("does not display another user's address", async () => {
  render(<AccountMethods ownerId="other" />);
  await screen.findByText(/Impossible/);
  expect(screen.queryByText(/example.invalid/)).toBeNull();
});
it("does not infer association from the email", async () => {
  auth.getUser.mockResolvedValue({
    data: { user: { ...user, identities: user.identities.slice(0, 1) } },
  });
  render(<AccountMethods ownerId="test" />);
  expect(await screen.findAllByText("Non associé")).toHaveLength(2);
});
it("handles incomplete identities and unconfirmed addresses", async () => {
  auth.getUser.mockResolvedValue({
    data: {
      user: { ...user, identities: undefined, email_confirmed_at: null },
    },
  });
  render(<AccountMethods ownerId="test" />);
  expect(await screen.findAllByText("Statut indisponible")).toHaveLength(2);
  expect(screen.queryByRole("button")).toBeNull();
});
it("checks session again before a password request", async () => {
  render(<AccountMethods ownerId="test" />);
  const button = await screen.findByRole("button");
  auth.getUser.mockResolvedValue({ data: { user: { ...user, id: "other" } } });
  fireEvent.click(button);
  await screen.findByText(/Impossible/);
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
});
it("uses the current verified address on explicit request only", async () => {
  render(<AccountMethods ownerId="test" />);
  const button = await screen.findByRole("button");
  fireEvent.click(button);
  await waitFor(() =>
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(user.email, {
      redirectTo: window.location.origin + "/auth?recovery=1",
    }),
  );
  await screen.findByText(/Consultez/);
  fireEvent.click(button);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
});
