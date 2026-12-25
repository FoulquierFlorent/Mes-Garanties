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
          Pour préremplir vos fiches, les photos ou PDF peuvent être transmis à OpenAI, directement
          ou via Lovable. Le résumé transmet à OpenAI, via Lovable, le texte extrait des
          justificatifs et les références de la fiche. Vous pouvez garder la lecture locale et
          l’ajout manuel, ou retirer votre accord depuis Foyer → Mon compte.
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-auto min-h-11 max-w-full whitespace-normal text-center [overflow-wrap:anywhere]"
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
