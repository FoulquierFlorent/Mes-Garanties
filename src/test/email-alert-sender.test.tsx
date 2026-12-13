import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn(), result: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mocks.read }) }) }),
      update: (patch: unknown) => { mocks.update(patch); return { eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: mocks.result }) }) }) }; },
    }),
  },
}));
vi.mock("@/components/TestEmailButton", () => ({ TestEmailButton: () => null }));

import { EmailAlertPreferences } from "@/components/EmailAlertPreferences";
import { SENDER_EMAIL } from "@/lib/email-sender";

describe("préférences de rappel par e-mail", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.read.mockResolvedValue({ data: { email_alert_lead: "1m", email_alerts_enabled: true }, error: null });
    mocks.result.mockResolvedValue({ data: { email_alert_lead: "1m", email_alerts_enabled: false }, error: null });
  });
  afterEach(cleanup);

  it("affiche l’adresse d’envoi vérifiée", () => {
    expect(SENDER_EMAIL).toBe("noreply@mesgaranties.com");
    render(<EmailAlertPreferences householdId="h1" userId="u1" />);
    expect(screen.getByText("noreply@mesgaranties.com")).toBeTruthy();
  });

  it("permet de désactiver les rappels du membre et vérifie l’enregistrement", async () => {
    render(<EmailAlertPreferences householdId="h1" userId="u1" />);
    const toggle = screen.getByRole("checkbox", { name: "Recevoir les rappels par e-mail" });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeDisabled());
    expect(toggle).not.toBeChecked();
    expect(mocks.update).toHaveBeenCalledWith({ email_alert_lead: "1m", email_alerts_enabled: false });
    expect(screen.getByLabelText("Me prévenir")).toBeDisabled();
  });

  it("restaure la préférence en cas d’absence de confirmation serveur", async () => {
    mocks.result.mockResolvedValue({ data: null, error: null });
    render(<EmailAlertPreferences householdId="h1" userId="u1" />);
    const toggle = screen.getByRole("checkbox", { name: "Recevoir les rappels par e-mail" });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(toggle).not.toBeDisabled();
  });
});
