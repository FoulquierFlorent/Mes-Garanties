import { describe, expect, it } from "vitest";
import { firstYearReminderForItem, selectedAlertKeys } from "@/lib/warranty";
import { matchesSearch, upcomingDeadlines } from "@/lib/deadlines";
import { receiptDisplayName } from "@/lib/receipt-upload";
import { repairInputError } from "@/lib/repairs";

const item = { id: "test", name: "Lave-linge", purchase_date: "2026-01-10", warranty_months: 24, warranty_details: { base: { start_date: "2026-02-01" } }, alerts: ["1m"] };

describe("audit fiabilité — garanties, rappels et justificatifs", () => {
  it("ne déclenche pas de rappel de première année pour une garantie inexistante ou désactivée", () => {
    expect(firstYearReminderForItem({ ...item, warranty_months: 0 })).toBeNull();
    expect(firstYearReminderForItem({ ...item, alerts: [] })).toBeNull();
    expect(firstYearReminderForItem({ ...item, warranty_months: 12 })).toBeNull();
  });
  it("part de la date de livraison enregistrée", () => {
    expect(firstYearReminderForItem(item)).toBe("2027-02-01");
  });
  it("garde les échéances visibles quand les rappels sont coupés", () => {
    const events = upcomingDeadlines([{ ...item, alerts: [] }], "2026-01-01", 20);
    expect(events.map((e) => e.kind)).toEqual(["end"]);
  });
  it("ignore les clés d’alerte inconnues et les doublons", () => {
    expect(selectedAlertKeys(["1m", "1m", "demain"])).toEqual(["1m"]);
  });
  it("retrouve le numéro d’achat et les dates", () => {
    expect(matchesSearch({ ...item, order_number: "FACT-2026-123" }, "fact-2026-123")).toBe(true);
    expect(matchesSearch(item, "2026-01-10")).toBe(true);
  });
  it("affiche les noms de fichier sans préfixes techniques", () => {
    expect(receiptDisplayName("123e4567-e89b-12d3-a456-426614174000-facture.pdf")).toBe("facture.pdf");
    expect(receiptDisplayName("1767225600000-ticket.jpg")).toBe("ticket.jpg");
    expect(receiptDisplayName("2026-facture.pdf")).toBe("2026-facture.pdf");
  });
  it("refuse des dates d’intervention incohérentes et des montants invalides", () => {
    expect(repairInputError({ id: "1", type: "paid", dropDate: "2026-02-02", returnDate: "2026-02-01" })).not.toBeNull();
    expect(repairInputError({ id: "2", type: "paid", amount: -1 })).not.toBeNull();
    expect(repairInputError({ id: "3", type: "paid", partsWarrantyMonths: 0.5 })).not.toBeNull();
    expect(repairInputError({ id: "4", type: "paid", amount: 0, partsWarrantyMonths: 6, dropDate: "2026-02-01", returnDate: "2026-02-02" })).toBeNull();
  });
});
