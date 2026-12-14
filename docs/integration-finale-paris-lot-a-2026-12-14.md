# Clôture de l'intégration du bilan dans la recette Paris

14 décembre 2026. **Aucune mise en production, fusion dans main, migration distante, signature, publication ni dépense autorisée par ce dossier.**

## Révisions et rapprochement

- Base Paris relue : `474be886252b3e8b513a46c4b41e1c62774156dc`. Branche du bilan : `128b20b4310e9e768280b754a92e8209789e7f32`.
- Comparaison des arbres Git : 63 des 64 fichiers src modifiés/ajoutés par le lot A identiques (mode et empreinte), aucun absent. Les 32 fichiers de migration 0000..0031 sont identiques à la référence `02e2e0e7f0405a7a1d771b6c394ce1b7aa5ba49e`.
- Unique différence : `src/components/Receipts.tsx`. La version Paris conserve le parcours Photo/Galerie/PDF, la pagination, les erreurs, le téléchargement, la lecture OCR et la confirmation de suppression ; elle remplace l'ouverture par URL signée par un aperçu privé, téléchargé sans cache, avec libération de l'URL locale. Les tests `private-previews.test.tsx` complètent les tests historiques. Conserver cette version, ne pas la remplacer par la version du lot A.
- Conclusion : les corrections applicatives du bilan étaient déjà intégrées à Paris. Aucun fichier fonctionnel n'est réécrit dans cette opération. Connexion Paris/Apple/Lovable, achats/restauration, aperçus privés, migrations, branche main et natif préservés.
- Les deux fichiers du candidat de retrait (SQL de recette hors journal et scénario Storage/Auth réel) sont repris à l'identique pour vérifier cette version. **Ne pas appliquer ce SQL au projet hébergé par ce workflow.** Pas de migration 0032. Le test démarre une pile locale jetable, ne dispose d'aucune clé distante et nettoie la pile à la fin.
- La CI finale regroupe les tests applicatifs, TypeScript, compilation avec paramètres fictifs, simulation locale du Worker et recette locale de conservation des fichiers. Les résultats doivent être lus sur le commit exact, pas déduits des anciennes recettes vertes. Les secrets et workflows de déploiement ne sont pas utilisés.

## Conditions restantes (liste fermée)

- La recette de l'application intégrée doit réussir. Corriger uniquement ses anomalies bloquantes constatées.
- La mise à disposition effective sur la cible autorisée reste à confirmer ; les branches et la version iOS existante ne prouvent pas un déploiement. Vérifier la connexion, la présence du contrat de retrait, les justificatifs et la restauration sur iPhone/iPad.
- Le retrait réversible ne libère pas le quota gratuit et ne constitue pas un effacement définitif. Anciennes versions et procédure de suppression du compte à respecter avant bascule. Les sept pièces historiques ne sont pas déclarées récupérées. Les refontes secondaires restent reportées. Aucune reprise d'audit ou de prototype.
- Voir le dossier de clôture d'origine : https://github.com/FoulquierFlorent/Mes-Garanties/blob/work/fiabilite-lot-a-20261213/docs/cloture-bilan-et-recette-2026-12-14.md .

**Phase d'intégration : rapprochement des sources terminé. Phase de validation finale : CI et tests sur cible/appareils.**


## Résultat de clôture technique du 14 décembre 2026

[Recette GitHub 49387607731](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49387607731), commit applicatif `3b69d9419d229f1c169921a16567e89e1a343018` : les deux jobs sont terminés avec succès.

- 588/588 tests (82 fichiers), TypeScript et compilation Web réussis.
- Simulation Worker : démarrage/retour de connexion Apple, Lovable, Google sur les deux origines, refus sans état, isolation du Sandbox et jeton invalide, six produits Apple, panne de boutique et identité incohérente. Aucun achat ni connexion réelle.
- 34/34 groupes de recette Auth/PostgREST/Storage sur pile locale, notamment trois identités fictives authentifiées, confidentialité, retrait concurrent, upload PDF simultané, conservation des octets et de l'entretien, révocation, restauration. Pile supprimée.
- Contrôle SQL en lecture seule sur le projet isolé Paris `cohfcprkwiszcenxzalg` : les deux colonnes de retrait, la RPC et les deux buckets privés sont présents ; DELETE direct authentifié refusé. Deux comptes existants, zéro fiche. Aucun changement de données ou de schéma.
- Aucun changement des sources fonctionnelles depuis le rapprochement. Aucune nouvelle correction prioritaire identifiée par cette recette. Ne pas répéter la suite sans modification applicative pertinente.

**Clôture : développement, rapprochement et recette automatisée du lot A terminés.** Le seul passage restant pour cette version est sa mise à disposition effective sur la cible autorisée et sa recette iPhone/iPad. La connexion réelle et les achats sur appareil ne sont pas prouvés par les simulations. Le déploiement et le nouveau build ne sont pas déclarés réalisés. La corbeille ne libère pas le quota gratuit ; la suppression définitive et les travaux structurels reportés ne sont pas présentés comme achevés. Ne pas modifier main, la production, la facturation ni publier sans les autorisations requises.
