# Audit de préparation à l'intégration — 13 décembre 2026

**Décision : ne pas fusionner globalement, ne pas déployer.** Le chantier de fiabilité est une révision de travail, pas le prochain build TestFlight prêt à distribuer. Les progrès du laboratoire et ceux de la publication actuelle sont distincts.

## État constaté dans GitHub (lecture seule)

Comparaisons à la révision `9b81c24a492b360ea5d4351597f2e3dc91f2dcde`, avant ce rapport :

| Branche de référence | Révision | Commits propres au chantier / propres à la référence | Relation |
| --- | --- | --- | --- |
| fix/apple-release-privacy-20261203 | 69a0bdb | 28 / 0 | Descend directement du candidat de sortie |
| fix/ios-staging-auth-20261202 | e220d6b | 57 / 26 | Divergence |
| db/production-0025-0031 | 02e2e0e | 57 / 20 | Divergence |
| main | 17568f2 | 319 / 1 | Divergence |
| mes-garanties-play-billing | 9972220 | 267 / 12 | Divergence |

Le diff GitHub contre le candidat Apple contient 92 fichiers modifiés ou ajoutés, dont des prototypes et des tests. Aucune migration Drizzle, ressource native Android/iOS, configuration Capacitor, dépendance, route d'abonnement ou règle d'authentification protégée n'a changé dans ce diff. Une comparaison exhaustive des arbres Git a confirmé 196 fichiers protégés identiques (mode et hash Git), avec zéro ajout ou retrait dans ce périmètre. Le manifeste figé dans experiments/integration-audit/release-baseline.json et le contrôle CI check.mjs rendent cette séparation vérifiable à chaque nouvelle révision du chantier. Le contrôle n'est pas une preuve d'identité de la base réellement hébergée ni une certification de sécurité. Il ne doit pas être appliqué tel quel à une future branche de migration autorisée.

### Dernières recettes

- Run 49170501549 : 553 tests, TypeScript, build Web réussis.
- Run 49171036167 : 559 tests réussis, deux échecs de résumé liés à Blob.text absent dans jsdom ; compilation non validée à cette révision. Les tests de résumé doivent utiliser l'environnement Node réel. Le correctif est soumis à une nouvelle CI.
- Run 49171036198 : **257 contrôles Auth/Storage réussis** ; la recherche photo est comprise dans le plafond fictif commun. Aucun appel IA facturable. Les 257 contrôles ne sont pas une validation des routes hébergées.
- Les recettes iOS/Android existantes et l'état de la soumission App Store ne sont pas revérifiés dans ce chantier. Aucun nouveau build natif ni TestFlight n'est lancé.

## Lots d'intégration : ordre proposé

| Lot | Éléments | Condition de passage |
| --- | --- | --- |
| A — compatibilité existante | Recherche, filtres, alertes désactivées, dates et exports ; validation de saisie ; téléchargements ; bibliothèque et sauvegarde ZIP en lecture seule | Retenir les correctifs indépendants après revue des dépendances sur la cible exacte, vérifier les règles RLS réelles et la récupération des documents ; ne pas assimiler la suppression actuelle à une transaction atomique |
| B — amélioration sans nouveau schéma | Détection indicative des objets similaires, lecture locale d'abord, mémoire temporaire du scanner, bornes du résumé | Tests de consentement/session et de dossiers volumineux ; vérifier le comportement du gateway en recette sans appel facturable non autorisé ; aucun changement de quota commercial. Le résumé doit encore vérifier l'édition réelle, le plan et l'état des fichiers. |
| C — stockage indépendant | Import idempotent, corbeille, associations multiples, reprise et réutilisation des factures | Schéma réel et RLS revus sur copie isolée, API d'upload, contrôle des droits et révisions, reprise et vérification des octets, compatibilité anciens clients. Aucun transfert réel ou purge. |
| D — garanties et historique | Formulaires commerciaux, journal transactionnel des changements, consultation | Connecter API et révisions aux vraies fiches, prévenir les anciennes écritures, valider création/suppression, rôles, restauration, lettres et exports. Les cartes de lecture sont intégrées à la branche, les éditeurs et l'historique ne sont pas activés. |
| E — finances et IA | Réservations atomiques extract/summary/pilot/photo | **Reprendre « analyse et scan etc dans les finances » avec Florent.** Valider coûts et plafonds réels, droits par plan, permissions d'édition et limites du fournisseur. Les quatre chemins réels n'utilisent pas encore le budget fictif. |
| F — application sur appareil | Version de recette sur iPhone/iPad ; installation, achats et restauration en sandbox, import/lecture, mode hors connexion, export et accessibilité | Fixer la cible Web/native et le projet isolé, choisir un runner standard gratuit dont l'éligibilité a été vérifiée. Aucune signature, publication ou mise en ligne sans autorisation. |

## Risques et actions bloquantes

1. **Corbeille suivie et passerelle** : l'adaptateur de corbeille utilise encore un UPDATE direct. Le laboratoire journalisé refuse ces UPDATE pour les objets suivis ; le RPC de restauration journalisée doit être raccordé avec la révision et le timestamp attendus. Ne pas supprimer la règle qui interdit les écritures directes. Les documents eux-mêmes ne sont pas encore journalisés pour toutes les transitions. Les routes actuelles et nouvelles ne partagent pas encore la même autorité de transition.
2. **Anciens clients** : la suppression legacy vérifie les dossiers puis supprime la ligne ; un upload concurrent entre ces opérations peut créer un orphelin. Pas de suppression physique automatique. Les écritures legacy des durées et métadonnées peuvent écraser les nouvelles données si les deux générations d'API coexistent sans garde serveur. Définir un mode compatibilité ou un blocage de l'écriture avant activation.
3. **Provenance** : 7 pièces historiques inaccessibles (5 images et 2 OCR, pas 7 factures indépendantes). Constat antérieur uniquement. Inventaire protégé et preuve de provenance du propriétaire requis. Ne rien attribuer sans preuve.
4. **Révocation et transfert de foyer** : les rôles owner/admin/member/reader des tests ne sont pas une validation du modèle réel. Tester le départ, les droits de modification, la lecture de l'historique et la protection des données antérieures. Les anciennes copies téléchargées ne sont pas récupérables par révocation.
5. **Résumé** : le nouveau contrôle compare maintenant la valeur précédente du résumé avant UPDATE ; une liste de fichiers peut néanmoins changer pendant l'analyse. Le flux Lovable et la politique d'accès/plan nécessitent encore une recette. Le budget atomique est une fixture, non un appel aux fournisseurs.
6. **Finances** : aucune dépense supplémentaire ni nouveau quota. Le modèle économique reste une simulation. La discussion est réservée au volet finances demandé par Florent.
7. **Schéma de sortie** : le lot 0025–0031 et le candidat Apple restent indépendants. Aucun numéro de migration supplémentaire, aucune action Lovable, aucune modification de données distantes.

## Recette minimale sur cible isolée avant intégration

- Comparer les révisions et les migrations réellement présentes sur la cible de test ; vérifier en lecture seule la disponibilité des fonctions attendues et les droits des comptes fictifs.
- Exécuter tests et compilation sur la révision exacte. Préparer un inventaire de fichiers fictifs et une matrice d'accès entre propriétaire, admin, membre, lecteur, extérieur.
- Tester l'iPhone et l'iPad : téléchargement PDF/image et ZIP, ouverture du document, ajout par galerie et PDF, clavier/date, navigation retour, données incomplètes, interruption réseau, achat et restauration sandbox. Pas de paiement, aucune IA facturée sans accord.
- Valider les fichiers originaux avant/après, les nombres d'associations, les erreurs/reprises, et l'absence de fuite d'un autre foyer ; ne pas demander de test Android physique à Florent qui n'a pas d'appareil Android.
- Documenter les anomalies, mettre en évidence les changements de schéma/permissions nécessaires, préparer un retour arrière réversible avant tout choix de déploiement.
- Soumettre le lot d'intégration à une validation distincte, sans fusion globale du chantier ni publication automatique.

Les prochaines tâches concrètes sont de réparer le raccordement de la corbeille journalisée et de préparer une matrice des dépendances d'intégration de A et B. Tous les contrôles de cette révision sont limités à des fichiers du dépôt, des tests et des données fictives.

## Incrément de raccordement suivant

Run 49171390643 : le contrôle des 196 fichiers protégés et l'absence de référence au laboratoire dans 204 fichiers runtime sont validés ; TypeScript réussit, mais la configuration globale des tests appelle `window` en environnement Node, empêchant l'exécution des tests de résumé. Le setup est désormais conditionné à un environnement avec navigateur, sans changer les tests jsdom. Le raccordement corbeille/historique candidat ajoute la lecture du timestamp/révision via RLS, la transaction journalisée vérifiant le JWT, le refus de révision absente, et un adaptateur de consultation en lecture seule. La recette couvre les confirmations périmées, la concurrence et le retrait d'adhésion. Les composants et leurs adaptateurs restent non déployés et les données de laboratoire fictives. Les finances « analyse et scan etc » restent à reprendre séparément avec Florent. La nouvelle recette doit réussir avant de déclarer cet incrément validé.

## Répétition de transfert — incrément suivant

Le run 49171829521 valide 563 tests, TypeScript et build, et 49171829437 valide 282 contrôles Auth/Storage. Le lot A distinct a validé 428 tests (49172307651), puis un correctif a suspendu provisoirement la suppression côté client ; une erreur de chemin de test a été corrigée sur cette branche. Le laboratoire ajoute la copie d'originaux d'une source gelée, avec manifeste d'approbation, réservation unique, reprise après interruption, vérification des octets et publication indépendante ou liaison journalisée. Voir docs/document-library-v2.md. Aucun fichier réel ni migration. Le raccordement des politiques réelles et le traitement des écritures pendant une bascule restent à faire ; le sujet analyses/scans dans les finances reste réservé à Florent.

## Nouvel import et protection des originaux

Le run 49175620341 confirme la recette du lot A après suspension de la suppression (428 tests, 192 fichiers protégés). Les runs 49175792580 et 49175792594 confirment 563 tests et 315 contrôles du laboratoire. Le nouveau protocole d'upload v2 traite les nouveaux PDF, la concurrence avec la corbeille, le rattachement journalisé et la conservation indépendante sous approbation explicite, ainsi que l'attente de revue si la cible a changé sans autorisation de fallback. Voir docs/document-library-v2.md. Le raccordement au schéma et aux accès réels, les autres formats, l'interface d'import et la reprise supervisée restent à faire. Les 7 pièces historiques réelles restent hors de ce test. Les finances « analyse et scan etc » restent à reprendre séparément.

## Incrément formats et OCR

Correction de l'erreur de déclaration du fixture d'import v2 (49177271209). Nouveau support candidat PDF/JPEG/PNG/WebP avec type lié à l'intention et à la publication, et dérivé OCR privé borné, lié à l'empreinte d'un original actif. Le scénario vérifie une véritable image PNG fictive, la concurrence et les droits. Les essais ne font aucun appel IA. La reprise supervisée, l'interface d'import et la prise en charge HEIC restent à préparer ; aucune migration ou publication. Le lot A et les finances restent indépendants.

## Incrément HEIC et revue supervisée

Les recettes 49178559220 (573 tests, TypeScript, build Web) et 49178559173 (379 contrôles) valident l'import PDF/images et OCR séparé. Le candidat étend la classification/stockage aux conteneurs HEIC/HEIF fixes compatibles et ajoute le registre de revue, liste privée et publication indépendante sur seconde confirmation de l'auteur. Les tests HEIC utilisent un conteneur synthétique non décodable : ne pas les présenter comme validation de l'aperçu ou OCR d'un iPhone. Les tests contrôlent la perte de droits, l'empreinte, la concurrence et le maintien des originaux. Les interfaces réelles et la récupération supervisée d'autres états restent à raccorder. Finances « analyse et scan etc » à reprendre séparément. Aucune migration distante ni publication.

## Écran des imports en attente

Les recettes 49180387218 (576 tests, TypeScript et build Web) et 49180387184 (410 contrôles) sont validées. Le nouveau composant UploadReviewPanel et son adaptateur de laboratoire lié au périmètre permettent de retrouver les imports vérifiés en attente, demander une seconde confirmation et contrôler le reçu. Aucun montage dans l'application réelle. Les tests de portée, de changements de compte, de confirmation et de résultats partiels sont à valider sur cette révision. La compatibilité HEIC reste une validation du stockage synthétique, pas de l'aperçu iPhone. Les points suivants sont le regroupement des interfaces candidates sur un parcours cohérent, la conception d'un adaptateur authentifié pour une cible de recette réellement isolée et le plan de compatibilité des anciens clients. Les finances « analyse et scan etc » restent à reprendre séparément avec Florent. Aucun changement de production.

## Parcours candidat unifié

Les recettes 49187878563 et 49187878531 valident 585 tests et 417 contrôles. Le nouveau parcours DocumentWorkspace regroupe les quatre écrans, lit les originaux indépendamment des objets, vérifie les téléchargements, et ajoute des confirmations de corbeille/restauration liées à la révision du document et à l'espace sélectionné. Les tests UI et les scénarios Auth/Storage sont ajoutés ; validation CI requise. L'intégration du vrai schéma, des rôles et des routes serveur, la protection des anciens clients, la reprise des imports non terminés et des 7 pièces historiques restent distinctes. Les finances « analyse et scan etc » restent à reprendre séparément. Aucune migration distante ni publication.

## Passerelle vers le schéma applicatif — 14 décembre 2026

Les recettes 49188766508 (594 tests, TypeScript, compilation Web) et 49188766391 (443 contrôles Auth/Storage) valident le parcours unifié. Le modèle laboratoire n'est pas celui de l'application : public.household_members ne définit pas les rôles synthétiques, public.items utilise user_id, et les fonctions historiques peuvent déplacer ou supprimer des fiches. Le nouveau candidat sous experiments/document-schema-bridge applique d'abord les 32 migrations officielles à une base jetable, puis teste une passerelle additive liée aux vrais objets et foyers, une copie fictive conservant la source, la bibliothèque sous JWT et les transitions de documents journalisées. Le choix de droits (membre actuel en lecture, propriétaire ou créateur actuel en gestion) est conservateur et devra être validé avant activation ; il n'invente pas de droits admin/reader dans le schéma existant. Les clés étrangères protègent les objets liés, mais les anciens transferts/jonctions, les écritures legacy concurrentes et l'effacement de compte nécessitent une adaptation explicite. Le lot A et l'ancienne bibliothèque restent inchangés. Cette recette ne valide pas les migrations de la cible hébergée et n'active aucune route réelle. Aucune modification du journal Drizzle, des achats, de main, des données ou des finances. Nouvelle CI requise.

## Périmètre du bilan initial et correction de compatibilité

Florent confirme le 14 décembre 2026 que le chantier doit rester limité aux réparations et améliorations du bilan. Le stockage indépendant, l'historique et la corbeille répondent au problème de perte/récupération des justificatifs et ne doivent pas devenir une extension fonctionnelle indéfinie. Le lot A reste le premier ensemble intégrable à vérifier sur appareil. Les 594 tests (49190360778) et les 443 contrôles du laboratoire (job verify de 49190360775) ont réussi. La nouvelle recette de schéma a exécuté les 32 migrations puis échoué sur la garde du seed. Correction de la garde, tests des anciens RPC de foyer et diagnostic des risques d'effacement de compte sans effectuer de suppression. Les nouvelles vérifications doivent réussir avant toute activation. Les autres axes du bilan (durées/garanties, cycle de vie, rappels, achats, exploitation) restent à fermer ou à isoler comme reportés ; ne pas multiplier les prototypes au-delà des correctifs nécessaires. Le sujet financier « analyse et scan etc » reste à traiter séparément avec Florent. Aucun changement de production, aucune migration, aucun frais.

## Transactions de garantie et réparation sur le schéma historique

Lot A : 497 tests réussis, build et TypeScript validés (49198179251, révision d967eabbc109ce3f6e723c5fe2cd86ba4044c219), 192 fichiers protégés. Le chantier structurel ajoute à la passerelle locale des révisions de public.items et trois transactions atomiques de modification : durées commerciales, métadonnées/assurance et interventions. Les tests de droits, collisions, conservation et journal sont ajoutés. Les anciens UPDATE d'une fiche gérée sont refusés ; activation réelle interdite tant que les autres écrivains et l'effacement ne sont pas raccordés. Ce travail ferme un risque du bilan, sans nouvelle fonction commerciale ni migration de production. Aucune dépense supplémentaire, aucune publication. Nouvelle CI requise.

## Cycle de vie réel, corbeille et correction du SQL

La nouvelle recette 49198582545 a échoué au chargement du candidat SQL ; correction de la condition CASE. La recette générale 49198582523 (594 tests) et les 443 contrôles du laboratoire restent réussis ; le lot A est validé à 497 tests (49198179251). Ce candidat ajoute sur les tables réelles recréées localement les états explicites de possession distincts du SAV, les transitions réversibles de fiche avec révision et journal, le raccordement de la corbeille d'objets à la passerelle, et le refus des anciennes suppressions/mutations de stockage d'une fiche gérée. Le test doit démontrer que l'original indépendant et l'ancien fichier restent identiques. Aucun changement de garantie, attribution, droits ou prix automatique. Aucun déploiement. La gestion des anciens clients, l'activation atomique du marquage, les lectures et tâches historiques, les écrivains non raccordés et l'effacement de compte restent des obstacles explicites à la mise en service. Les 7 pièces historiques ne sont pas récupérées par cette simulation. Finances réservées à la discussion avec Florent. CI requise.

## Interfaces gérées raccordées au contrat du schéma réel local

Recettes 49269280963 et 49269281018 réussies : 594 tests applicatifs, 443 contrôles Auth/Storage, 126 contrôles de compatibilité et 56 tests SQL historiques. Le lot A reste vert à 497 tests (49198179251). Nouveau raccordement candidat du formulaire commercial, historique et corbeille existants au contrat ManagedItemGateway et à l'adaptateur local des vraies tables. Révision et lecture de confirmation, refus des droits retirés et des écritures périmées, aucun envoi d'une fiche JSON entière. Les tests UI et les scénarios réels supplémentaires sont à valider. Ce n'est pas une activation des routes réelles ; la totalité des anciens écrivains, les services authentifiés, les dossiers historiques et l'effacement de compte restent à traiter. Les finances « analyse et scan etc » restent hors de ce lot. Aucune migration distante ni publication.

## Effacement de compte : phase documentaire personnelle

La nouvelle recette locale limite l'effacement aux comptes fictifs strictement personnels et à un manifeste exact, protégé et confirmé. Elle distingue préparation, vérification des octets, retrait Storage avec reprise, puis nettoyage relationnel atomique. Aucun effacement de compte Auth, changement de foyer, abonnement, historique partagé ou donnée réelle. Les tests vérifient une interruption et la préservation des factures d'autres personnes. La procédure complète de compte, les cas partagés et les anciennes écritures privilégiées restent bloquants ; ne jamais présenter cette expérience comme une suppression de compte utilisable. Les 7 pièces historiques restent à identifier avec preuves. Le volet finances est hors périmètre. CI requise.

## Inventaire de sortie d'un foyer et comptes mixtes

178/178 contrôles de compatibilité, 56/56 SQL, 443/443 Auth/Storage (49297426580) et 602/602 tests (49297426593) validés. Le nouvel inventaire serveur en lecture seule traite les dépendances présentes et historiques des comptes partagés, distingue membres restants/ancien créateur, attributions, fichiers non résolus, support, invitations et entitlements/checkout, sans divulguer les données. Un correctif ferme le cas SQL indéterminé dans le test de périmètre d'effacement personnel. Ce diagnostic n'autorise jamais une suppression, un transfert de propriétaire ou un changement d'abonnement. Le workflow partagé complet et l'effacement Auth restent à définir/valider ; aucun refus définitif du droit d'effacement n'est introduit dans l'application. Aucun accès aux 7 pièces historiques réelles. CI requise. Aucune migration distante ni publication.

## Départ de foyer — cas simple et conservation des originaux

Le dernier diagnostic a réussi ses contrôles d'identité et d'attribution ; correction de la réservation fictive opened_at. Une sortie volontaire limitée aux membres sans attribution commune ni dépendance administrative, financière ou de provenance est ajoutée au schéma local, avec confirmation distincte. Le test vérifie l'enchaînement explicite départ puis effacement documentaire personnel, sans perte d'originaux du foyer. Les cas de créateur, ancien membre avec attributions, dernier membre et paiement sont exclus de ce protocole, sans prétendre traiter leur effacement complet. Pas de modification des fonctions existantes, ni des migrations, ni de la production. Nouvelle CI requise.

## Cas partagé attribué — double accord de responsabilité

602 tests, 443 contrôles Auth/Storage, 218 contrôles de compatibilité et 56 SQL réussis au commit 736d13e. Nouveau scénario local limité aux fiches et originaux déjà communs : proposition et acceptation distinctes des membres, inventaire exact, refus des conflits et annulations, respect de la formule Famille existante, révisions et conservation des bytes. Départ séparé ; aucune propriété civile, facture privée, abonnement, auteur historique ou compte Auth transféré/effacé. Conservation du reçu et des dépendances résiduelles à traiter avant toute activation. CI requise. Le lot A reste le candidat de corrections immédiatement intégrables ; aucun nouveau prototype hors bilan, aucun frais, aucune migration distante.
