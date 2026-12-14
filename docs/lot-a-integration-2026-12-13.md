# Mes Garanties — lot A sans modification de schéma
Date : 13 décembre 2026.

**Candidat d'intégration isolé, non déployé.** Aucun changement de branche de préproduction, main, version de sortie Apple/Google, données distantes, migration, paramètres de facturation ou quotas. Aucun crédit Lovable, runner payant ni appel IA facturable. Aucune fusion n'est autorisée par ce commit.

## Origine et compatibilité
- Base de préproduction : `e220d6b939a69e78ac99173ec655456541b3a541` (fix/ios-staging-auth-20261202).
- Référence commune pour les fichiers du lot : `69a0bdbdcfd71def63fb6da8f16bdc2c06e817db`.
- Source du lot historique : `df5aed000178fc92067c6801d84ef5465ec9dc4f`, issue de six incréments validés sur la base Apple ; recette source 49130628345.
- Branche exhaustive de fiabilité : `6439b717df1faffb617784288e545490e40798c2`, recettes 49171829521 (563 tests, TypeScript, build Web), 49171829437 (282 contrôles Auth/Storage sur données fictives). Ces résultats ne sont pas ceux de ce candidat distinct.
- Comparaison à trois arbres : 35 fichiers src modifiés dans le lot historique, 34 dont le contenu et le mode de la base de préproduction correspondent exactement à la référence. Un conflit : src/test/migration-journal.test.ts. Le test de la base de préproduction est intégralement conservé. Aucun fichier supprimé.
- Les 192 fichiers protégés (migrations, natif, dépendances, anciens workflows, auth et achats, y compris le test de migrations) sont identiques à la base de préproduction. Le contrôle automatisé doit échouer si le candidat modifie ce périmètre.

## Contenu
- Bibliothèque de justificatifs existants, en lecture seule, filtrée et paginée : elle ne crée pas une bibliothèque indépendante et ne récupère pas les pièces orphelines.
- Sauvegarde ZIP locale des documents autorisés par sélection, bornée (100 objets, 250 fichiers, 32 Mio), sans chiffrement automatique. Aucune suppression des fichiers ; une erreur de lecture interrompt l'export.
- Téléchargement individuel des justificatifs, contrôles du PDF, affichage des échecs.
- Rappels et préférences, recherche, dates, filtres, exports et validation de saisie.
- Suppression legacy plus prudente (refus si les dossiers contiennent des pièces ou si la lecture est impossible) mais non atomique : une écriture concurrente peut laisser un orphelin. **Ne pas déclarer ce chemin de suppression prêt pour la production** tant que ce risque n'a pas été traité. Les fichiers ne sont pas effacés par la suppression de fiche dans ce candidat.
- Exclus de ce lot : stockage indépendant, nouvelle corbeille, historique transactionnel, nouvelles durées commerciales et formulaires, détection des doublons, nouveaux changements de scanner, budgets IA, récupération historique. Ces fonctionnalités restent sur leur branche de travail. Ne pas les activer via les prototypes.
- Le sujet « Analyse et scan etc dans les finances » est inscrit dans le dossier financier du chantier principal et reste à reprendre avec Florent. Aucun changement de tarifs ou de quota.

## Fichiers repris à l'identique du lot historique
- `src/components/DocumentBackup.tsx`
- `src/components/DocumentLibrary.tsx`
- `src/components/EmailAlertPreferences.tsx`
- `src/components/Receipts.tsx`
- `src/components/RepairsSection.tsx`
- `src/lib/deadlines.test.ts`
- `src/lib/deadlines.ts`
- `src/lib/document-backup-access.ts`
- `src/lib/document-backup.ts`
- `src/lib/document-library-access.ts`
- `src/lib/document-library.ts`
- `src/lib/inventory-csv.ts`
- `src/lib/item-deletion.ts`
- `src/lib/legal-warranty.ts`
- `src/lib/phrases.ts`
- `src/lib/receipt-upload.ts`
- `src/lib/repairs.ts`
- `src/lib/warranty-email.ts`
- `src/lib/warranty.ts`
- `src/routes/_authenticated/affaires-classees.tsx`
- `src/routes/_authenticated/app.tsx`
- `src/routes/_authenticated/calendrier.tsx`
- `src/routes/api/public/jobs/send-warranty-reminders.ts`
- `src/routes/index.tsx`
- `src/test/audit-reliability.test.ts`
- `src/test/document-backup-access.test.ts`
- `src/test/document-backup.test.ts`
- `src/test/document-library-access.test.ts`
- `src/test/document-library.test.ts`
- `src/test/email-alert-sender.test.tsx`
- `src/test/item-deletion.test.ts`
- `src/test/receipts.test.tsx`
- `src/test/right-banner.test.tsx`
- `src/test/warranty-email.test.ts`

## Validation et intégration
La recette dédiée vérifie les protections de la base de préproduction, exécute tous les tests, TypeScript et la compilation Web sur le runner standard public Ubuntu, sans secrets de déploiement. Elle ne modifie aucune base et ne construit aucun IPA. Le contrôle des anciens workflows est statique : aucune action manuelle de signature, de déploiement ou de publication n'est autorisée sur cette branche. Les déclencheurs push existants sont restreints à d'autres branches.

Avant l'intégration sur une cible hébergée : vérifier en lecture seule la révision effective et les migrations, les droits RLS et le stockage des comptes fictifs ; traiter la concurrence de suppression ; vérifier les sessions et le départ du foyer ; tester le ZIP, les téléchargements et le partage sur iPhone/iPad. La recette Web n'est pas une validation sur appareil. Préparer un retour arrière et demander une autorisation distincte pour tout déploiement ou bascule. Conserver intégralement les originaux et la provenance des pièces inaccessibles.

## Lot A — protection provisoire contre la suppression concurrente

La recette 49172307651 a validé 428 tests, TypeScript, la compilation Web et les 192 fichiers protégés. Le contrôle par listes successives puis DELETE ne peut pas garantir qu'un nouvel upload ne survient entre ces opérations. Dans cette seule branche candidate, le chemin de suppression d'une fiche est donc suspendu : l'écran explique la raison, ne propose aucune confirmation destructive et l'ancien helper refuse toute suppression sans appeler Supabase. Il n'y a pas de fausse mise à la corbeille, de changement de statut, d'effacement de document ou de requête de mutation. Cette limitation temporaire concerne même les fiches vides. Les tests contrôlent le refus, la concurrence et l'interface non destructive ; une nouvelle recette reste nécessaire.

Cette mesure est une décision de sûreté du candidat, pas une modification des droits ni de la version actuellement installée. Les clients anciens et appels directs restent soumis aux règles serveur existantes : elle ne résout pas la course à l'échelle de la production. Le chemin de suppression des comptes reste distinct et inchangé. Pour lever la suspension, raccorder les imports et les transitions de corbeille à une autorité serveur commune : verrou sur la fiche, intentions d'upload, conservation des fichiers, restauration conditionnée à la révision, droits du foyer et journal ; vérifier le traitement des clients anciens et les réconciliations. Le laboratoire de bibliothèque indépendante fournit déjà des composants transactionnels validés, mais son schéma n'est pas celui de la base réelle. Aucune migration ni autorisation de déploiement. Le volet financier « Analyse et scan etc » reste à reprendre séparément.

Recette 49174380996 : 427 tests réussis, un échec du contrôle statique lié à import.meta.url transformé en URL HTTP sous jsdom. TypeScript et les 192 fichiers protégés validés. Le test utilise maintenant le chemin relatif à la racine du dépôt, comme les contrôles de migrations existants. Nouvelle recette requise.

## 14 décembre 2026 — droits des exports et de la bibliothèque existante

La recette 49175620341 a validé 428 tests, TypeScript, build Web et 192 fichiers protégés après suspension de la suppression. Le nouveau correctif cible un risque du bilan sans introduire de fonctionnalité supplémentaire ni schéma : une fiche encore visible sous une ancienne politique RLS (notamment avant 0031) ne suffit pas à autoriser un ancien membre du foyer. Les lectures vérifient explicitement l'adhésion courante de chaque foyer et le propriétaire des objets personnels. La sélection ZIP, la préparation, la remise de l'archive et le téléchargement d'un justificatif comparent aussi le propriétaire et l'identifiant de foyer attendus. Les pages de bibliothèque déjà chargées sont revérifiées avec la nouvelle page ; si une vérification échoue, l'ancien affichage est effacé. Un téléchargement de taille différente de la liste est refusé. Les identifiants de portée sont uniquement conservés en mémoire pour ces vérifications, pas ajoutés au ZIP. Aucun appel de mutation, aucune modification du schéma, aucun changement de prix ou quota.

Limites : contrôles ponctuels côté client, pas un verrou transactionnel ni une révocation des fichiers déjà téléchargés. Un changement de droits après la dernière vérification, un remplacement de même taille ou une modification qui revient à l'état initial ne peuvent pas être exclus par les anciennes APIs. Le schéma indépendant à empreintes et révisions reste un chantier distinct. L'application actuellement distribuée est inchangée. CI et recette sur iPhone/iPad requises.

## Rapprochement des correctifs du bilan — 14 décembre 2026

Le run 49193426440 a réussi 435 tests, TypeScript et build Web. Les vérifications du laboratoire complet ont réussi 594 tests et 443 contrôles Auth/Storage ; la passerelle sur 32 migrations réelles a réussi 62 contrôles et les 56 tests SQL existants. Le nouveau candidat reprend sélectivement les lecteurs de durées commerciales déjà testés, les échéances et rappels, les exports CSV/PDF, l'affichage des garanties sans échéance et la vérification facultative des doublons (lecture seule). Le contrôle de suppression du lot A et les derniers contrôles de portée des documents sont conservés. Une durée inconnue ou future n'est pas assimilée à une garantie expirée ou active. Les dates civiles mal formées ne génèrent plus de fausse échéance légale. Les anciennes règles légales et les offres restent inchangées. Le nouvel éditeur n'est pas activé faute de protection transactionnelle des anciens clients. Une fiche avec durée personnalisée ou incertaine bloque l'ancien formulaire d'années, et son contrat existant reste consultable par téléchargement authentifié. La vérification des doublons ne fusionne ni ne supprime aucune fiche ; elle vérifie la session et l'adhésion courante. Aucun appel IA. Nouvelle CI requise. L'intégration et les tests physiques restent distincts de toute publication.

## 14 décembre 2026 — fiabilité des enregistrements et interventions

Après validation du lot consolidé (481/481, run 49194669448), les éditeurs existants de garanties, assurance, réparations, achat et suivi SAV utilisent un contrôle préalable de la fiche et du périmètre, ainsi qu'une vérification de la ligne effectivement retournée. Les champs scalaires sans texte privé (durées, état/date de renvoi, dates d'achat, prix selon le champ) sont comparés dans la requête conditionnelle ; les valeurs JSON et le texte privé ne sont jamais introduits dans les URLs de filtres. Cette vérification préalable détecte une fiche déjà modifiée, mais n'est pas une transaction de comparaison atomique des JSON : des anciens clients ou des écritures simultanées restent un risque. Le nouvel éditeur de durées personnalisées reste désactivé. Les formulaires de contrat et assurance gardent le snapshot d'ouverture ; une modification préexistante est refusée. La consultation du contrat utilise le téléchargement authentifié. Un fichier dont l'envoi est confirmé est réutilisé pour la même tentative de formulaire, et reste dans l'ancien dossier si la sauvegarde des métadonnées n'aboutit pas ; aucun effacement automatique. Une réponse de transfert incertaine peut encore nécessiter une vérification manuelle.

L'édition ciblée des réparations conserve les entrées historiques non reconnues et les attributs inconnus, refuse les identifiants ambigus et ne prétend pas calculer une échéance à partir d'un historique incohérent. Le calcul légal normal n'a pas été modifié ; aucune nouvelle durée légale ou règle de remboursement/revente n'est introduite. Les lettres SAV conservent les six catégories enregistrées ; les dates de renvoi impossibles ou futures sont refusées. Tests de non-régression et vérification de la ligne retournée ajoutés, CI requise. Aucun changement de migrations, offres, compte, ni publication. Le protocole de recette du dossier de clôture devra être exécuté sur la nouvelle révision après validation.

Recette 49196458180 : 495 tests réussis, protection des 192 fichiers validée, mais compilation TypeScript bloquée par cinq appels d'écriture sur une fiche éventuellement absente. Correction explicite avant chaque appel, contrôle des durées lors d'une modification de contrat, annulation du téléchargement de contrat sur changement de fiche/périmètre, refus des valeurs historiques non affichables et échéances hors plage. Nouvelle CI requise ; pas de déploiement.

Recette 49196675121 : 495/496 tests réussis, échec sur le débordement d'une prolongation après 9999. Le format ISO à année étendue commençait par un signe + et pouvait perdre la comparaison lexicographique face à une date civile valide. La conversion refuse désormais chacune des dates calculées hors plage avant toute comparaison. Tests de remplacement, garantie payante et fin de mois ajoutés. Aucun changement de durée légale. Nouvelle CI requise.
