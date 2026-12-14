# Mes Garanties — chantier de fiabilité isolé

Ce lot est distinct du candidat App Store déjà préparé. Il ne contient aucun changement de schéma, aucun secret, aucune donnée utilisateur et aucun déploiement. Le lot Drizzle 0025–0031 et le build de sortie existant restent indépendants.

## Correctifs proposés dans cette branche

- Suppression prudente : pas d'effacement automatique des fichiers avec une fiche. L'inspection des deux dossiers est obligatoire et une suppression SQL sans ligne retournée n'est pas un succès. Limite : la consultation des dossiers et la suppression de la ligne ne constituent pas une transaction commune. Une corbeille et un verrou serveur contre les imports concurrents restent à concevoir.
- Justificatifs : téléchargement individuel sans abonnement, affichage des erreurs de stockage, noms lisibles, pagination, contrôle du PDF et réutilisation de la fonction d'import.
- Rappels : aucune alerte par objet signifie aucun rappel automatique ni e-mail pour cet objet. Les dates de fin restent consultables ; le délai d'e-mail est un réglage personnel. La tâche d'e-mail utilise la date civile française. Les anciens enregistrements sans préférence explicite gardent le comportement standard.
- Recherche : numéro de facture/commande et dates ; résultats des garanties expirées visibles pendant une recherche.
- Informations : préciser la portée des garanties et de la valeur d'achat. Aucun recalcul général des durées légales ou historiques.
- Interventions : validation des dates, montants et durées avant sauvegarde.

## Travaux distincts à préparer avant intégration

1. **Conservation** : examiner les justificatifs sans objet sur une copie protégée. Ne jamais associer sur la seule similarité de nom, taille ou date. Préserver les originaux et leurs empreintes ; établir propriétaire et provenance, puis demander validation du rattachement. Ajouter un modèle de documents indépendants des objets, une relation plusieurs-à-plusieurs, des liens explicites au foyer et une corbeille à restauration contrôlée. Tester concurrent uploads, suppression, retrait de membre, restauration, export et dédoublonnage par empreinte dans le même périmètre d'accès. Aucun partage global entre foyers.
2. **Autorisations** : définir propriétaire, administrateur, membre et lecture seule. Toutes les protections devront être imposées côté serveur et par RLS ; ne pas se contenter de masquer les boutons. Traiter départ, séparation et transfert d'un objet sans exposer de données privées.
3. **Garantie** : distinguer durée de présomption et garantie, date de livraison, ancienneté, achat professionnel/consommateur, garantie transmissible, garantie commerciale à durée en mois ou date/à vie. Vérifier la transposition de la directive sur le droit à la réparation, le champ et les dates d'effet. Au 13 décembre 2026, Légifrance L217-13 affiche six mois tandis que les pages Service-Public et économie.gouv.fr annoncent douze mois ; ne pas appliquer une durée nouvelle rétroactivement sans texte et règle d'application confirmés. Sources : https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044142545 ; https://www.service-public.gouv.fr/particuliers/vosdroits/F11094 ; https://www.economie.gouv.fr/particuliers/mes-droits-conso/bien-consommer/tout-savoir-sur-la-garantie-legale-de-conformite .
4. **Cycle de vie** : distinguer garantie expirée, bien revendu/donné/jeté/remboursé, et réconcilier entretien/réparation. Conserver les preuves d'achat. Séparer références produit, facture, commande et série sans perdre les anciennes données.
5. **Achats** : résolution des réservations ambiguës avec preuve de la boutique ; ne pas affaiblir les verrous contre les doubles paiements. Valider restaurations, renouvellements, remboursements et changement de formule. Vérifier le retour au gratuit sans effacer ni empêcher la récupération des documents ; ne pas modifier les prix dans ce lot.
6. **Exploitation** : alertes sur les échecs de tâches et d'e-mails, reprise des envois manqués sans doublons, quotas et suivi du coût réel de stockage/analyse, limitations d'abus et export complet des documents du compte. Prévoir sauvegardes et récupération testées.
7. **Publication** : compléter CGV, confidentialité, médiation et preuves des fournisseurs effectifs. Les connexions Apple et Lovable sur la cible indépendante doivent être réellement validées. Aucun transfert, aucun achat, aucune mise en service ou soumission n'est autorisé par cette branche.

Les changements structurants de schéma seront préparés séparément du lot de sortie 0025–0031 ; ne pas générer ni appliquer une migration 0032 par l'agent Lovable.

## Incréments suivants

- Copie de secours ZIP locale, sélection explicite, contrôle des droits et des tailles. Tests automatisés : 421/421 avant la bibliothèque. Pas de changement de schéma.
- Bibliothèque de justificatifs en lecture seule et conception de la bibliothèque indépendante/corbeille : voir `docs/document-library-v2.md`. La reprise des fichiers orphelins et le modèle relationnel restent à implémenter et tester.

## Revue d'intégration

Voir `docs/integration-readiness-2026-12-13.md` : comparaison exacte des branches, contrôle automatique de la base Apple, lots à reprendre et points bloquants. Les tests du laboratoire ne valent pas une activation des fonctionnalités. Les 257 contrôles du run 49171036198 sont validés ; la recette de résumé nécessite encore le correctif des tests en environnement Node. Le sujet finances « analyse et scan etc » reste ouvert et réservé à la discussion demandée par Florent.

## Cadre confirmé le 14 décembre 2026

Le travail reste celui du bilan de fiabilité, conformément à la confirmation de Florent. Ne pas élargir le périmètre à des fonctionnalités sans lien avec les problèmes constatés. Privilégier la fermeture des anomalies, les tests de non-régression, la recette du lot A et les décisions d'intégration. Le stockage indépendant et la corbeille servent à corriger le risque d'orphelins et de perte d'accès ; leur activation est encore bloquée par les anciennes opérations, la provenance des pièces historiques, l'effacement de compte et les validations réelles. Ne pas considérer les tests fictifs comme une récupération des 7 pièces historiques. Les finances « analyse et scan etc » restent à reprendre séparément. La publication Apple/Google et le lot 0025–0031 restent indépendants.
