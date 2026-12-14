# Mes Garanties — dossier de clôture et de recette du bilan de fiabilité

**14 décembre 2026 — arrêt des extensions de périmètre.** Priorité aux anomalies du bilan initial. Ce dossier n'autorise ni publication, ni fusion, ni déploiement, ni migration distante, ni dépense. Il ne constitue pas un certificat de mise en production.

## 1. Révisions et preuves

| Périmètre | Révision du code vérifié | Preuve |
|---|---|---|
| Lot A consolidé, basé sur la préproduction | `9d52d0f0a4c4ac840661c8580e6b5527551979d9` | [481/481 tests, TypeScript, build Web et 192 fichiers protégés](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49194669448) |
| Branche exhaustive de fiabilité | `6b4d51e658c3a3b62e128729646a4eb5dd3e4184` | [594/594 tests, TypeScript, build Web et 196 fichiers protégés](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49192344681) |
| Stockage indépendant et droits | Même branche exhaustive | [443 contrôles Auth/Storage, 62 contrôles sur schéma applicatif, 56 tests SQL](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49192344660) |

Les suites se recouvrent : ne pas les additionner en un nombre de tests uniques. Les documents utilisés en laboratoire sont fictifs. Le HEIC du laboratoire est un conteneur synthétique, pas une photographie décodable.

Références relues à la clôture (aucune bascule de ces branches) :

- `fix/ios-staging-auth-20261202` : `e220d6b939a69e78ac99173ec655456541b3a541`
- `fix/apple-release-privacy-20261203` : `69a0bdbdcfd71def63fb6da8f16bdc2c06e817db`
- `main` : `17568f276862bc933a7f785b4deef89eeb64fa37`
- `db/production-0025-0031` : `02e2e0e7f0405a7a1d771b6c394ce1b7aa5ba49e`
- `work/fiabilite-audit-20261213` : `6b4d51e658c3a3b62e128729646a4eb5dd3e4184`
- `work/fiabilite-lot-a-20261213` : `9d52d0f0a4c4ac840661c8580e6b5527551979d9`

Le lot A ne contient pas les schémas expérimentaux. La branche de sortie Apple, le build 8 déjà préparé, le lot 0025–0031 et les achats existants sont distincts. Aucune nouvelle version native n'a été signée, publiée ou transférée vers TestFlight.

## 2. Bilan point par point

| Point du bilan initial | Résultat et état de clôture | Condition restante |
|---|---|---|
| Recherche, filtres, références, dates, visibilité des garanties expirées | Correctifs présents dans le lot A ; tests automatisés réussis | Recette physique |
| Alertes désactivées et dates de rappel | Correctifs du lot A ; calendrier, lecteur des échéances et e-mail cohérents ; pas de rappel d'une durée inconnue | Recette visuelle et vérification de la tâche e-mail réelle sans envoi non autorisé |
| Validation des réparations et interventions | Correctifs de saisie repris ; pas d'élargissement des durées légales | Recette physique |
| Justificatifs accessibles et export ZIP | Lot A : bibliothèque en lecture seule, téléchargement individuel, copie ZIP sélectionnée avec contrôle du foyer et de la portée | Test d'enregistrement/partage sur iOS ; pas de restauration automatique ; pas d'archive chiffrée |
| Suppression prudente | Lot A : suspension explicite de la suppression définitive des fiches ; aucun effacement automatique des justificatifs | Corbeille réelle à raccorder ; vieux clients et API restent à protéger |
| Doublons | Lot A : contrôle facultatif, borné, sur les fiches du périmètre autorisé ; aucun merge ni suppression | Vérifier les suggestions sur données fictives ; dédoublonnage de fichiers indépendant non activé |
| Garanties commerciales en mois, date, à vie et inconnue | Lecture, affichage, rappels, exports et classification intégrés au lot A ; date civile invalide non transformée en échéance ; anciens sélecteurs bloqués si une durée personnalisée/incertaine existe | Le nouvel éditeur n'est pas activé ; la protection transactionnelle de toutes les anciennes écritures reste nécessaire |
| Cycle de vie réel du bien | Distinction entre garantie expirée et conservation de la fiche ; statuts de retour existants conservés | Revente, don, mise au rebut, remboursement et transfert ne sont pas un nouveau statut global validé ; aucune règle de cessation de garantie ou de valeur n'est déduite automatiquement |
| Bibliothèque indépendante, corbeille, historique, import, reprises et OCR | Parcours candidat et transactions validés sur laboratoire ; première passerelle de lecture et de corbeille validée sur les tables réelles recréées à partir des 32 migrations du dépôt | Reprendre les transactions d'import, revue, historique et corbeille des objets dans le schéma réel ; adaptateurs authentifiés, anciens clients, droits, réconciliation ; aucune activation |
| Confidentialité des foyers | Vérifications explicites de l'adhésion courante dans le lot A ; départ/retrait testé dans le laboratoire et la passerelle ; transfert privé non consenti refusé | Schéma effectif de la cible et opérations de création/jonction/transfert de foyer à rendre compatibles ; pas de déploiement de la règle candidate sans validation |
| Effacement de compte | Flux historique inchangé ; diagnostic local en lecture seule des incompatibilités avec les nouveaux liens | Procédure complète d'effacement compatible avec les originaux personnels, l'attribution et les foyers partagés ; ne jamais désactiver le droit d'effacement ni autoriser un ancien flux destructeur incompatible |
| Sept pièces historiques | Plan de rapprochement et copie fictive idempotente validés, conservation des originaux | 5 images et 2 textes OCR signalés inaccessibles antérieurement, pas 7 factures ; provenance et inventaire actuel non vérifiés ; aucune récupération réelle déclarée |
| Achats et abonnements | Fichiers protégés intacts ; 56 contrôles SQL historiques repassés sur schéma jetable | Ne pas confondre avec achat ou restauration sur appareil ; aucun prix ou quota changé |
| Exploitation et coûts | Bornes d'analyse et budgets fictifs étudiés dans le laboratoire, exports protégés | Surveillance réelle des tâches, reprise d'envois, coûts et plafonds à valider séparément ; sujet réservé « analyse et scan etc dans les finances » |
| Publication / documents administratifs | Hors de ce chantier ; aucun changement | Reprendre uniquement dans le chantier de sortie autorisé |

## 3. Recette sur appareil — protocole prêt, pas encore exécuté

### Préconditions

- Utiliser uniquement une cible de recette approuvée, des comptes fictifs et des fichiers sans données personnelles. Confirmer en lecture seule la branche, le hash, les migrations et les droits effectifs de cette cible.
- Ne pas remplacer le build 8 ni utiliser la branche de production. Une version native spécifique du lot A nécessite d'abord une compilation/signature compatible avec les moyens gratuits autorisés. Le build Web réussi ne prouve pas l'existence d'un IPA.
- Tester l'iPhone puis l'iPad. Aucun Android physique n'est demandé à Florent. Les achats, si testés séparément, restent exclusivement dans le sandbox déjà autorisé ; pas de transaction réelle ni de nouvel appel IA.
- Jeux de test : un PDF fictif valide, un PDF invalide, une image JPEG/PNG, une vraie photo HEIC fictive sur iPhone, deux articles différents d'une même facture, un achat identique explicitement répété, des fiches sans garantie ou sans prix, une fiche à garantie expirée. Préparer les comptes A (propriétaire), B (membre), C (extérieur) dans la cible isolée approuvée.

### Recette du lot A (schéma existant)

| ID | Action | Résultat attendu |
|---|---|---|
| A01 | Connexion, déconnexion, reconnexion A et B | Aucun nom/document d'un compte précédent |
| A02 | Ajout manuel, PDF valide par Fichiers, photo via Photos/appareil | Enregistrement confirmé, original disponible |
| A03 | PDF incorrect ou vide | Erreur explicite, aucun faux succès |
| A04 | Interrompre la connexion pendant l'ajout puis réessayer | Pas de nouvelle fiche créée par inadvertance ; document à vérifier en cas de résultat incertain |
| A05 | Rechercher par nom accentué, facture, commande et catégorie | Résultats pertinents ; fiches expirées restent retrouvables |
| A06 | Ouvrir bibliothèque, changer filtre PDF/image, charger une autre page | Résultats et limites explicites ; aucun texte OCR présenté comme facture |
| A07 | Télécharger le PDF et l'image d'une fiche expirée | Original lisible/enregistrable ; vérifier taille et octets du fichier test |
| A08 | Préparer ZIP de deux fiches, enregistrer dans Fichiers | Archive lisible, inventaire et sommaire, photos et justificatifs attendus ; pas d'identifiant de profil exporté |
| A09 | Préparer ZIP puis retirer B du foyer via une cible autorisée | Refus de remettre l'archive après perte de droits |
| A10 | B quitte le foyer après lecture d'une page de bibliothèque ; actualiser | Données obsolètes effacées, pas de nouveau téléchargement |
| A11 | Rechercher des doublons sur même achat, puis un produit différent sur même facture | Suggestions prudentes, sauvegarde distincte toujours possible |
| A12 | Vérifier fin de mois, année bissextile, durée legacy, date erronée | Pas d'échéance inventée ; affichage cohérent |
| A13 | Désactiver alertes d'une fiche ; consulter calendrier et accueil | Échéance visible, rappels absents |
| A14 | Saisir dates d'intervention inversées ou montant négatif | Refus et message compréhensible |
| A15 | Ouvrir confirmation de suppression, même sur fiche vide | Message non destructif, aucun fichier/objet supprimé |
| A16 | Vérifier l'export CSV/PDF autorisé par la formule existante | Pas de changement d'offre ni d'échéance ; fichiers récupérables selon les droits |
| A17 | Navigation, clavier, retour, orientation iPhone/iPad et texte long | Aucun bouton bloqué ni débordement empêchant l'usage |

**Ne pas essayer de forcer la création de garanties personnalisées ni l'ouverture du nouveau parcours documentaire sur le lot A : les écrivains et routes de cette phase ne sont pas activés.**

### Recette future du stockage indépendant (uniquement après raccordement et autorisation)

- Vérifier les droits de lecture/édition réels, la révision des objets et documents, les tentatives concurrentes, la corruption, la reprise, l'OCR local et le format HEIC réellement fourni par iOS.
- Vérifier le départ du membre, l'absence de partage implicite, l'invitation et le changement de foyer ; aucun fichier personnel ne change de périmètre sans décision explicite.
- Vérifier le traitement des anciens clients et des écritures concomitantes, le retour arrière, l'effacement de compte, les anciens documents et les fichiers orphelins avant d'autoriser l'activation.
- Comparer inventaire des originaux, empreintes, associations et droits avant/après. Aucune purge automatique et aucun rattachement sur similarité seule.

Pour chaque essai : noter révision/cible, appareil, résultat attendu, résultat constaté, PASS/FAIL, anomalie reproductible et preuve non sensible. **Aucune recette physique ni récupération réelle n'a été effectuée dans ce dossier.**

## 4. Décision de passage et retour arrière

Le lot A est un candidat de recette compilé et validé automatiquement, pas une version de production. Ne pas fusionner globalement la branche exhaustive. Les nouvelles tables, la corbeille et les transactions du laboratoire ne doivent pas être appliquées au projet hébergé. La suppression de compte, les anciens clients et la preuve de provenance des documents empêchent l'activation immédiate de ce stockage.

Avant toute action distante : accord distinct de Florent sur la cible, la révision et le périmètre ; contrôle des coûts à zéro ; copie/sauvegarde des données de test ; stratégie de retour arrière ; approbation explicite de l'opération exacte. Aucune commande de déploiement incluse. Si un test échoue, garder le candidat isolé et corriger le défaut, sans supprimer des originaux ni affaiblir les politiques d'accès.

**Cadre de fin :** ne pas créer de nouvelles fonctionnalités hors bilan. Ne pas déclarer les points structurels terminés simplement parce qu'une simulation a réussi. Le volet financier « analyse et scan etc » est réservé à la discussion avec Florent. Les points restants sont visibles dans ce tableau, plutôt que masqués par des pourcentages arbitraires. Aucun frais engagé dans cette phase de tests publics Ubuntu.


## 5. Gel du périmètre Work 4 — décision de finalisation du 14 décembre 2026

Le travail de clôture se limite au bilan initial, conformément à la demande de Florent d'arrêter l'extension du chantier. Aucun nouveau prototype, aucune fonctionnalité facultative, aucun perfectionnement spéculatif. Un défaut nouveau ne rouvre le périmètre que s'il empêche une utilisation essentielle, entraîne un risque concret de fuite/perte de données ou bloque la validation du candidat.

### Candidat de référence à tester

- Révision applicative figée : `d967eabbc109ce3f6e723c5fe2cd86ba4044c219` sur `work/fiabilite-lot-a-20261213`. [Recette 49198179251](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49198179251) : 497 tests annoncés réussis ; le job GitHub Actions a été relu et confirme le succès des tests, de TypeScript, de la compilation Web et du contrôle des 192 fichiers protégés. Cette révision remplace la référence plus ancienne du tableau §1 pour le lot A.
- Préproduction relue : `9aec2a3dbf5c3aecc6d52e4df349ca50d4e026f2`. Ancêtre commun : `e220d6b939a69e78ac99173ec655456541b3a541`. Comparaison GitHub dans les deux sens : 9 commits propres au lot A et 11 à la préproduction. Les seuls chemins propres à la préproduction sont `.github/workflows/ios-review-paris.yml` et `tools/mes-garanties-testflight/mg-paris8.mjs`, sans chevauchement avec les chemins modifiés du lot A. Cela ne vaut pas test d'une fusion, et aucun de ces deux fichiers n'est transféré ou remplacé ici.
- Le build 8, les achats, les migrations et le chantier de sortie restent indépendants. La présente clôture documentaire ne modifie aucun fichier applicatif.

### Liste fermée des étapes avant décision

1. **Terminé :** isoler les correctifs sans changement de schéma ; vérifier la CI de la révision applicative exacte et les écarts de branches.
2. **À vérifier avant recette distante :** identifier une cible isolée approuvée, confirmer les migrations et règles d'accès réellement présentes, préserver la configuration de connexion et les données de test ; vérifier le coût nul et le retour arrière. Ne pas déployer sur une cible partagée sans accord distinct.
3. **À exécuter sur le candidat :** obtenir une version de recette iPhone/iPad autorisée et réaliser les scénarios A01–A17 du §3 ; ne corriger que les échecs bloquants constatés. Aucun IPA n'a été produit par la recette Web.
4. **Décision de sortie obligatoire :** la suppression définitive des fiches est volontairement suspendue dans le lot A, y compris pour les fiches vides. Ne pas masquer cette limitation, ne pas réactiver une suppression non sûre pour obtenir une recette verte, et ne pas livrer cette régression comme si la fonctionnalité était complète. L'ancienne suppression de compte reste distincte. Si une correction serveur est nécessaire, la limiter au défaut bloquant, sans activer en bloc le laboratoire.
5. **Validation de Florent :** présenter les résultats et les limitations restantes ; aucune fusion, migration, signature ou publication automatique.

### Travaux isolés, non requis pour déclarer la recette du lot A terminée

Le stockage indépendant, l'historique transactionnel complet, les nouvelles corbeilles, les nouveaux éditeurs et les procédures expérimentales de transfert/effacement familial restent désactivés et reportés tant que leurs dépendances ne sont pas validées. Aucun risque critique ne doit être considéré résolu par ce report. Les sept pièces historiques (cinq images, deux textes OCR) font l'objet d'un incident de provenance distinct : rechercher et vérifier les preuves en lecture seule lorsque l'accès est autorisé ; aucun rattachement, aucune purge, aucun succès de récupération inventé. Le volet financier « analyse et scan etc » reste réservé à Florent. Pas de nouvelle extension.

**Conclusion : le développement du lot A est gelé, sa recette automatique est verte, et le travail suivant porte exclusivement sur la recette de la cible et la décision sur les vrais blocages de sortie.**


## 6. Cible Supabase de recette installée — 14 décembre 2026

Florent a explicitement autorisé l'installation du schéma exclusivement dans le projet isolé `mes-garanties-test-migrations` (ref `cohfcprkwiszcenxzalg`). La préproduction `suavbysbjsrfjwwolrnt` est restée en lecture seule. Pas de modification de main, de publication, d'achat ni de copie de données réelles.

- Source figée : [commit 02e2e0e](https://github.com/FoulquierFlorent/Mes-Garanties/commit/02e2e0e7f0405a7a1d771b6c394ce1b7aa5ba49e), journal Drizzle et fichiers SQL 0000 à 0031. Les 32 scripts ont été exécutés dans leur ordre d'origine en trois migrations de recette (0000–0010, 0011–0021, 0022–0031) ; les trois applications ont répondu success=true. Aucun script 0032 ni schéma expérimental installé.
- Vérification SQL post-installation : 11 tables publiques applicatives, toutes avec RLS ; 6 politiques de stockage des justificatifs/photos ; colonne opened_at présente. Les 2 comptes Auth préexistants sont conservés sans intervention ; aucune fiche, aucun foyer et aucun fichier réel.
- Deux buckets privés vides `receipts` et `item-photos` configurés comme ceux de préproduction (public=false, limites spécifiques null), conformément à la méthode SQL de création de buckets documentée par Supabase. Aucun objet Storage inséré ou supprimé par SQL.
- Comparaison en lecture seule entre test et préproduction : 79 définitions de colonnes et politiques pertinentes (items, households, household_members, maintenance_entries et politiques de receipts/item-photos) identiques, zéro différence. Ce contrôle ne couvre pas tous les RPC, les triggers, les paramètres Auth, les clés ni les achats.
- Recette SQL transactionnelle sous rôle authenticated et identités JWT fictives : refus de lecture et suppression par un extérieur, accès du membre limité au foyer, révocation des droits après retrait d'adhésion, accès du propriétaire. La suppression historique autorisée du propriétaire cascade sur l'entretien lié : défaut de conservation confirmé. ROLLBACK intégral ; zéro fiche et zéro entretien persistés. Pas de véritable connexion Auth ou transfert de fichier testé.
- Dernière CI documentaire après gel du périmètre : [49310618373](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49310618373), succès.

**Décision :** la cible SQL isolée est prête. L'installation du schéma n'est pas une correction de suppression. Le prochain passage doit éprouver uniquement le retrait réversible des fiches et la conservation des documents/entretiens, avec tests d'upload réellement concurrent via Storage API, puis intégrer le candidat et effectuer la recette iPhone/iPad. La procédure de laboratoire exhaustive n'est pas activée : elle a des dépendances sur les écritures anciennes et l'effacement de compte. Ne pas réintroduire de DELETE non sûr pour fermer ce point. Ne pas ajouter de nouvelles fonctionnalités ni créer un autre environnement. Le test sur appareil et une authentification/connexion de recette spécifique restent à effectuer.


## 7. Retrait réversible — candidat intégré et contrôlé (14 décembre 2026)

- Schéma candidat isolé : [a52afa5](https://github.com/FoulquierFlorent/Mes-Garanties/commit/a52afa545f3dfa3f42e29a0b40a47f3cdadea092), fichier `docs/lot-a-item-removal.sql` appliqué uniquement à `cohfcprkwiszcenxzalg`. Deux colonnes d'état/révision sur la fiche ; les originaux, le prix, les garanties et les interventions ne sont ni déplacés ni supprimés. Pas d'ajout au journal Drizzle et pas de migration 0032. L'ancien DELETE direct authentifié est refusé ; l'effacement de compte par service_role conserve ses permissions. Les deux colonnes nouvelles ne sont pas modifiables directement par les clients. La fonction RPC compare l'identité de la session, le propriétaire/périmètre attendu, la révision, l'état et l'adhésion courante verrouillée. Pour un foyer partagé, les droits de retrait/restauration correspondent aux anciens droits de suppression de 0031 (membre actuel) ; pour une fiche personnelle, son propriétaire.
- Recette SQL transactionnelle réelle sur la cible de test, sous rôle authenticated et identités JWT fictives : **17 groupes de contrôles réussis**, incluant extérieur, protections de privilèges, insert/update historique, retrait/restauration personnelle et partagée, révocation, révisions et conservation de l'entretien. ROLLBACK : 0 fiche, 0 intervention, 0 fichier, 2 comptes Auth préexistants inchangés. Aucun transfert physique via Storage API n'a été testé.
- Raccordement applicatif : [d4d0198](https://github.com/FoulquierFlorent/Mes-Garanties/commit/d4d0198b746f58f156d069c40e3886300e01738b). Corbeille/restauration sur la liste, contrôle de session et reçu exact, pas de relance automatique d'une action incertaine ; anciennes fiches sans état serveur conservent la notice non destructive. Les fiches retirées sont exclues des lecteurs actifs, rappels, calendrier et inventaires actifs ; documents, sauvegarde ZIP, historiques et comptabilité restent conservés. Le quota existant continue à compter les fiches conservées : aucune nouvelle politique commerciale ou purge n'est décidée.
- [CI 49316628494](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49316628494) : **507/507 tests**, 76 fichiers de tests, 10 nouveaux tests du contrat de retrait, TypeScript et compilation Web réussis, 192 fichiers protégés identiques, 197 fichiers runtime sans dépendance laboratoire interdite. Avis de sécurité Supabase : 5 catégories générales d'alertes, aucune mention spécifique des nouvelles fonctions de retrait dans le retour ; cela ne vaut pas une certification globale.
- Limites de sortie : pas de suppression définitive des fiches ni de libération de quota via cette corbeille. Les anciennes versions peuvent encore afficher une fiche retirée ; le DELETE direct échoue sur le nouveau schéma. Les anciens clients et routes historiques doivent être vérifiés avant une bascule. Aucun test de fichier réel/concurrence Storage, aucune installation iPhone/iPad et aucun nouveau TestFlight à ce stade. La préproduction et la version distribuée n'ont pas changé. Aucun crédit Lovable, runner payant ni achat.

**Décision de clôture :** candidat du lot A figé après cette correction, recette automatisée verte. Ne pas relancer les prototypes du stockage indépendant. Les seules étapes encore nécessaires sont la recette réelle de retrait/restauration et conservation des pièces, la vérification des anciens clients et de la limitation de quota avec Florent, puis les essais sur appareils et validation de sortie. Aucun transfert TestFlight, fusion, migration de production ou publication sans accord distinct.


## 8. Recette fichier réelle et préparation du site isolé — 14 décembre 2026

- [0805553](https://github.com/FoulquierFlorent/Mes-Garanties/commit/0805553c7191e32cdfe122b86d0e3755847fa60e), [CI 49317691227](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49317691227) : 507 tests, TypeScript, build Web et 192 fichiers protégés ; **34/34 groupes de recette Auth/PostgREST/Storage réels** sur pile locale temporaire, avec PDF et PNG fictifs, deux retraits concurrents, upload simultané, révocation, restauration et contrôle des empreintes. Destruction de la pile réussie. Aucun appel au projet hébergé par cette recette.
- Florent a autorisé la mise à disposition sur une adresse distincte et, si nécessaire, une distribution TestFlight interne. Projet Supabase isolé `cohfcprkwiszcenxzalg`, abonnement de l'organisation Free confirmé. Aucun compte de production ou service d'achat/IA n'est requis. La recette web doit utiliser exclusivement des comptes fictifs de cette base.
- Première tentative de déploiement [CI 49318965487](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49318965487) : les deux jobs de test réussissent, mais le job de déploiement échoue avant la première étape (aucun log d'exécution accessible). Les restrictions exactes de l'environnement GitHub `staging.` ne sont pas lisibles avec le connecteur. Ne pas les modifier ou les contourner.
- Préparation d'un environnement d'autorisation séparé `recette-lot-a` : secret GitHub `CLOUDFLARE_API_TOKEN` dédié, jeton Cloudflare limité au compte concerné, permissions Workers Scripts Edit, Account Settings Read et Billing Read uniquement selon nécessité ; variable facultative `RECIPE_CLOUDFLARE_ACCOUNT_ID`. Ne pas transmettre de secret dans le chat ni réutiliser les secrets de la préproduction. L'utilisateur doit configurer le secret via GitHub. Limiter l'environnement à la branche de recette si possible.
- Le job ne s'active que sur une demande explicite marquée `[recette-deploy]` ; il exige la CI verte, un contrôle du forfait Cloudflare Free, la preuve que le Worker distinct n'existe pas, puis un dry-run avant création. Pas de modification de facturation, de DNS, de Worker existant ou de secrets distants. La configuration ne contient que la clé publique du projet de test et désactive les achats et IA. Le fichier d'authentification est adapté uniquement dans le checkout éphémère de compilation pour reconnaître précisément l'origine de recette comme test et désactiver les connexions sociales ; tests et TypeScript sont alors rejoués. Aucun changement de la source d'authentification protégée.
- Adresse prévue : `https://mes-garanties-recette-lot-a.foulquier-f.workers.dev`. **Non déployée et non vérifiée à cette étape.** Ne pas présenter l'adresse comme disponible ni envoyer un nouveau build TestFlight avant la preuve de déploiement et la vérification d'un compte de recette. Les comptes existants du projet isolé n'ont pas de mot de passe configuré ; la recette physique nécessitera une connexion de test valide, sans reprendre les identifiants de production. Aucun achat, e-mail ou demande de récupération déclenché. Aucun nouvel IPA signé.

Prochaine action strictement limitée : configurer l'autorisation dédiée, déclencher et vérifier le Worker, puis recette Safari sur iPhone/iPad. La version native existante pointe vers une autre origine ; elle ne doit pas être présentée comme une version native de ce lot. Prévoir un TestFlight distinct seulement si nécessaire et compatible avec la signature et les moyens gratuits autorisés.


## 9. Décision de clôture du bilan global — 14 décembre 2026

**Décision demandée par Florent : fermer le bilan général des défauts et incohérences de Mes Garanties comme chantier autonome.** Ne plus lancer de nouveaux audits globaux, de prototypes, de perfectionnements facultatifs ou de rapports intermédiaires Work 4 sur les mêmes sujets. Les résultats existants sont conservés. Cette décision n'est ni une attestation de sécurité exhaustive ni une déclaration de mise en production.

Références : [bilan initial du 13 décembre](https://github.com/FoulquierFlorent/Mes-Garanties/blob/work/fiabilite-audit-20261213/docs/audit-fiabilite-2026-12-13.md), candidat applicatif du lot A [d4d0198](https://github.com/FoulquierFlorent/Mes-Garanties/commit/d4d0198b746f58f156d069c40e3886300e01738b), [recette 49317691227](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/49317691227) : 507 tests et 34 groupes de recette réelle de stockage/authentification sur données fictives, compilation et protections réussies. La dernière branche du lot A relue avant clôture est 17b5e8fac6c423ba9d8b9373e85124a08a8b4dd4. Aucun changement de code applicatif dans ce commit de clôture.

### Classement final des points de l'audit

| Sujet | Décision |
|---|---|
| Recherche, dates, références, filtres, cohérence des rappels et saisie des interventions | Correctifs du lot A validés automatiquement ; reprendre uniquement les échecs concrets de recette finale. |
| Accès aux justificatifs, téléchargement et sauvegarde ZIP, doublons | Correctifs validés en recette ; vérifier l'enregistrement et le partage sur appareils, sans relancer la conception. |
| Retrait d'objet et conservation des preuves | Retrait réversible et restauration validés en environnement isolé ; pas de suppression définitive dans cette corbeille. Le quota gratuit inclut encore les fiches conservées. Ne pas masquer cette limitation. |
| Confidentialité des foyers | Correctifs et contrôles de révocation existants à conserver. Vérifier les droits effectifs sur la cible finale, y compris les aperçus privés et les liens déjà délivrés. Aucun droit de partage ne doit être élargi pour faciliter la sortie. |
| Durées et garanties commerciales | Lecteurs et calculs corrigés ; éditeur avancé et évolution du modèle juridique reportés. Aucune durée légale nouvelle déduite ou appliquée sans validation. |
| Cycle de vie complet des biens, rôles avancés, stockage indépendant, historique transactionnel, refonte de l'effacement des comptes | Travaux isolés, non activés ; pas de reprise ni de fusion globale du laboratoire. Ne pas présenter ces refontes comme livrées. La suppression de compte existante et son droit à l'effacement doivent rester fonctionnels. |
| Sept pièces historiques (cinq images, deux textes OCR) | Incident de données distinct, non résolu ni déclaré récupéré. Conserver les preuves, ne rien déplacer, attribuer ou effacer sans provenance vérifiée. Le dossier n'impose pas de recommencer l'audit général. |
| Achats, authentification, exploitation et publication | Repris dans le chantier de finalisation et de sortie déjà existant, non dans une nouvelle phase d'audit. Les branches Paris et démonstration Apple sont distinctes et ne doivent pas être supposées fusionnées ou déployées. |
| Analyse et scan dans les finances | Sujet réservé à une décision séparée de Florent, sans modification de prix, de quotas ni de services payants. |

### Suite unique : finalisation de la version, sans nouveau bilan

1. Intégrer le candidat et les corrections déjà validées à la cible de test autorisée, en coordination avec le chantier Paris/Lovable existant ; ne pas multiplier les environnements ou les tentatives concurrentes. Le déploiement séparé reste non confirmé ; ne pas considérer la préparation du workflow comme un déploiement.
2. Exécuter une seule recette finale sur les appareils prévus (iPhone et iPad) avec données fictives, incluant la conservation des documents, le retrait/restauration, les droits de foyer, les rappels et les parcours de connexion/abonnements pertinents. Distinguer une recette réelle des simulations. Conserver la séparation des projets et des achats Sandbox.
3. Corriger uniquement une anomalie reproductible qui empêche une fonction essentielle, menace la confidentialité ou la conservation des données, ou bloque la publication. Présenter la décision de sortie et les limitations restantes à Florent, sans nouvelle boucle d'améliorations générales.

Les risques critiques non résolus ne sont pas déclarés acceptés par cette clôture. Les points structurels peuvent rester désactivés tant qu'ils ne constituent pas une régression ou un danger pour la version publiée. Toute fusion, migration distante de production, dépense ou publication reste soumise aux autorisations convenues. Aucune modification de main ou de données dans cette opération.

**Le bilan initial est clos comme phase de travail distincte. La suite concerne uniquement la finalisation et la publication de Mes Garanties.**
