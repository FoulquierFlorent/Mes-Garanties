# Modèle économique et audit des dépenses — 13 décembre 2026

Document hors ligne, aucune modification des prix, des plans, des comptes fournisseurs ou des quotas de production. Aucun achat, appel IA, changement de formule ou déploiement. La recette précédente a réussi 544 tests fonctionnels, TypeScript, la compilation et 245 contrôles Auth/Storage dont l'admission atomique de l'IA. Les limites testées restent des unités fictives, pas un plafond en euros.

## Recettes par abonnement

Prix TTC du code src/lib/plans.ts. Hypothèse de calcul : TVA française métropolitaine de 20 % et commission store de 15 % sur la base HT. Vérifier les relevés de ventes et les conditions réellement applicables au compte ; aucune confirmation d'adhésion au programme Apple. Le taux de 15 % est disponible aux membres du Small Business Program Apple ; Google indique 10 % + 5 % pour les abonnements renouvelables avec Play Billing en EEE. Un scénario de sensibilité à 30 % n'est pas une affirmation de la commission applicable.

| Offre | TTC mensuel | TTC annuel | Recette mensuelle estimée après TVA/commission | Recette annuelle ramenée au mois |
| --- | ---: | ---: | ---: | ---: |
| Solo | 2,99 € | 24,99 € | 2,12 € | 1,48 € |
| Famille | 4,99 € | 44,99 € | 3,53 € | 2,66 € |
| Titane | 9,99 € | 99,99 € | 7,08 € | 5,90 € |

Formule : prix TTC / (1+TVA) × (1-commission) / 12 pour un prix annuel. Il s'agit d'une recette économique moyenne, pas du calendrier réel des encaissements ni d'un bénéfice net. Les cotisations sociales, impôts, remboursements, support, marketing, change et autres frais doivent être ajoutés selon les relevés et le régime applicable. Ne pas compter les membres d'un foyer comme plusieurs abonnements payants.

## Postes de dépenses et limites

- Supabase : tarifs publics Free : 1 GB de fichiers, 500 MB de base, 5 GB de transfert non caché + 5 GB cachés/mois. Pro à partir de 25 USD/mois, 100 GB de fichiers et 250 GB de transfert pour chacune des deux catégories inclus ; stockage excédentaire annoncé à 0,0213 USD/GB-mois, transfert excédentaire à 0,09 USD/GB non caché ou 0,03 USD/GB caché selon conditions. Les plafonds et la facturation peuvent être au niveau organisation, inclure d'autres projets. Le Free n'est pas une garantie de disponibilité illimitée. Ne pas activer un plan payant, ni désactiver son plafond.
- Cloudflare Workers : Free limité notamment à 100 000 requêtes dynamiques par jour et 10 ms CPU par invocation ; offre payante à partir de 5 USD/mois. Aucun changement de plan. Vérifier les métriques et les limites des exports/traitements.
- Lovable : distinguer abonnement de développement, consommation du gateway IA et hébergement ; vérifier factures, crédits inclus et consommation réellement mesurée. Ne pas supposer que les crédits de développement couvrent l'IA des utilisateurs.
- App stores, domaine, e-mails, support, sauvegardes, sécurité, temps de maintenance : relever les coûts payés et annualiser les frais récurrents. Distinguer coûts communs à plusieurs applications et coûts imputables à Mes Garanties.
- Quatre chemins IA facturables identifiés dans ce périmètre : extraction classique (receipt-ai.functions.ts), résumé (receipt-summary.functions.ts), pilote OpenAI (receipt-openai.functions.ts), recherche pilote de photos de produits (product-photo.functions.ts). Le dernier dispose d'un cache/rythme par isolate, pas d'un plafond global. Les recherches catalogue non IA restent soumises aux limites des services tiers. Le résumé actuel doit aussi être audité : pas de contrôle du plan explicite dans cette route, texte cumulé non borné au niveau de la requête et réponse non plafonnée explicitement. Les gates de production doivent couvrir toutes les routes facturables, sans contourner les permissions de l'objet ou la politique de consentement.

## Sensibilité, pas des coûts observés

Le module economics.ts importe les prix actuels, calcule les recettes de cohortes par période, les coûts variables et fixes, le coût des comptes gratuits, la marge de contribution et le point mort. Les hypothèses doivent être fournies explicitement ; une valeur inconnue n'est pas remplacée par zéro.

Exemple entièrement fictif : réserver 20 % de la recette nette mensualisée de l'abonnement annuel à l'IA (pas une règle approuvée). À un coût moyen de 0,05 €/appel : Solo 5 appels entiers, Famille 10, Titane 23 par mois. À 0,01 €/appel : 29, 53 et 118 ; à 0,10 €/appel : 2, 5 et 11. Ne pas utiliser ces résultats comme quotas commerciaux : une moyenne ne constitue pas un coût maximal, les appels images/PDF, sorties et outils web peuvent être très différents, et les remboursements/impôts/frais variables ne sont pas inclus dans cette allocation.

Exemple de portefeuille fictif : 100 Solo mensuels, 900 gratuits ; 10 analyses payantes par Solo à 0,05 €, autres coûts variables de 0,15 € par Solo et 0,05 € par gratuit, 50 € de frais fixes mensuels. Recette estimée 211,79 €, coûts variables 110 €, contribution après frais fixes 51,79 €. Ni une prévision ni un résultat réel. Le scénario dépend notamment du taux de conversion, de la taille des fichiers, de la durée de conservation et du nombre de téléchargements. Tester des scénarios annuels, d'usage intensif et de hausse des coûts.

## Mesures nécessaires avant décision financière

1. Relever les recettes effectivement reversées par Apple/Google et les remboursements, sans modifier les abonnements.
2. Relever les factures et quotas actuels, dans leur monnaie d'origine, puis convertir au taux réellement facturé (ne pas assimiler USD et EUR).
3. Pour chaque chemin IA, borner la taille/complexité entrante, les tokens de sortie, les outils et tentatives ; obtenir un coût maximal documenté et vérifiable. Comptabiliser l'utilisation sans journaliser le texte, les images ou les données personnelles des factures. Le modèle ne déduit pas de coût de noms de modèles internes non tarifés publiquement.
4. Mettre les compteurs d'admission atomiques en relation avec ce coût maximal, inclure les chemins pilote photo et résumé, gérer l'incertitude et prévoir les plafonds fournisseurs. Faire approuver les montants réels avant d'activer des limites commerciales.
5. Contrôler les volumes de stockage, egress, fichiers dupliqués, requêtes dynamiques et bases de données ; prévoir alertes avant épuisement des ressources, sans supprimer les documents des clients.

Sources publiques consultées le 13/12/2026 :
- https://developer.apple.com/app-store/small-business-program/
- https://support.google.com/googleplay/android-developer/answer/112622
- https://www.economie.gouv.fr/entreprises/gerer-sa-fiscalite-et-ses-impots/autres-impots-et-taxes/entreprises-ce-que-vous-devez-savoir-sur-la-tva
- https://supabase.com/pricing
- https://supabase.com/docs/guides/storage/pricing
- https://supabase.com/kb/faqs/platform/egress-cost
- https://developers.cloudflare.com/workers/platform/pricing/

Les coûts réels et plafonds applicables au compte restent non vérifiés : pas de données de facturation privées consultées ni d'autorisation de dépense.

## Point explicitement à reprendre avec Florent — FINANCES

**« Analyse et scan etc dans les finances »** : demande explicite du 13 décembre 2026 de rouvrir ce sujet lors du prochain volet financier de Mes Garanties. Revoir séparément les coûts et avantages du scan/OCR local, du scan et de l'analyse IA des photos et PDF, des résumés et recherches de photos, des répétitions et de la réutilisation des factures. Comparer les coûts réels par abonnement mensuel/annuel et par foyer, les usages des comptes gratuits, les limites financières globales et les éventuels quotas commerciaux. Chiffrer avant toute décision, et ne fixer ni nombre d'analyses incluses ni plafond financier réel sans validation de Florent. Les limites de laboratoire et les exemples du modèle ne sont pas des décisions commerciales. À garder ouvert jusqu'à une discussion dédiée sur les finances.
