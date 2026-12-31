import { Button } from "@/components/ui/button";
import type { useReceiptAiConsent } from "@/hooks/useReceiptAiConsent";

export function ReceiptAiPreference({
  consent,
}: {
  consent: ReturnType<typeof useReceiptAiConsent>;
}) {
  return (
    <section aria-label="Autorisation d’analyse des justificatifs" className="space-y-2 text-sm">
      {!consent.granted && (
        <p>
          Pour préremplir vos fiches, OpenAI reçoit vos photos ou PDF directement ou via Lovable.
          Pour un résumé, Lovable transmet le texte extrait et les références de la fiche à OpenAI.
          Accord facultatif, révocable dans Foyer → Mon compte.
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!consent.ready || consent.saving}
        onClick={() => consent.change(!consent.granted)}
      >
        {consent.granted
          ? "Retirer l’autorisation d’analyse"
          : "Autoriser l’analyse de mes justificatifs"}
      </Button>
      {consent.failed && (
        <p role="status">
          Impossible de vérifier ou d’enregistrer votre choix. Vous pouvez continuer avec la lecture
          locale.
        </p>
      )}
    </section>
  );
}
