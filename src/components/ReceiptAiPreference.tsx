import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { useReceiptAiConsent } from "@/hooks/useReceiptAiConsent";

export function ReceiptAiPreference({
  consent,
  scanner = false,
}: {
  consent: ReturnType<typeof useReceiptAiConsent>;
  scanner?: boolean;
}) {
  const [localOnly, setLocalOnly] = useState(false);
  const compact = scanner && localOnly;
  const choiceStyle = "h-auto min-h-11 whitespace-normal px-2 py-2";
  return (
    <section aria-label="Autorisation d’analyse des justificatifs" className="space-y-2 text-sm">
      {consent.saving ? (
        <p role="status">Enregistrement du choix…</p>
      ) : !consent.ready ? (
        !consent.failed && <p role="status">Vérification de l’autorisation…</p>
      ) : (
        <div key={consent.granted ? "active" : compact ? "local" : "choice"} className="space-y-2">
          {consent.granted || compact ? (
            <div className="flex flex-wrap items-center gap-x-3">
              <span role="status" className="font-medium">
                {consent.granted ? "Analyse IA activée" : "Lecture sur cet appareil"}
              </span>
              {consent.granted ? (
                <button type="button" className="min-h-11 underline underline-offset-4"
                  onClick={() => consent.change(false)}>
                  Retirer l’accord
                </button>
              ) : (
                <button type="button" className="min-h-11 underline underline-offset-4"
                  onClick={() => setLocalOnly(false)}>
                  Options IA
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-xs leading-relaxed">Préremplissage par OpenAI avec vos photos ou PDF, directement ou via Lovable. Résumé sur demande avec le texte extrait et les références de la fiche envoyés à OpenAI via Lovable.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" className={choiceStyle}
                  onClick={() => consent.change(true)}>
                  Autoriser l’IA
                </Button>
                {scanner && (
                  <Button type="button" variant="outline" size="sm" className={choiceStyle}
                    onClick={() => setLocalOnly(true)}>
                    Continuer sans IA
                  </Button>
                )}
              </div>
            </>
          )}
          <details className="text-xs leading-relaxed">
            <summary className="cursor-pointer py-2 underline underline-offset-4">En savoir plus</summary>
            <p>Mes Garanties propose une analyse facultative. Pour préremplir une fiche, la photo ou le PDF peut être envoyé à OpenAI directement ou via Lovable. Si vous demandez un résumé, Lovable transmet le texte extrait et les références de la fiche à OpenAI.</p>
            <p className="my-2">La lecture locale et la saisie manuelle restent disponibles sans accord. Retirez votre accord dans Foyer → Mon compte pour arrêter les prochains envois. Les traitements déjà effectués restent inchangés.</p>
            <a href="/confidentialite" target="_blank" rel="noopener noreferrer" className="underline">Confidentialité et droits (nouvel onglet)</a>
          </details>
        </div>
      )}
      {consent.failed && (
        <p role="alert">Impossible de vérifier ou d’enregistrer votre choix. Vérifiez l’état de l’autorisation avant de continuer.</p>
      )}
    </section>
  );
}
