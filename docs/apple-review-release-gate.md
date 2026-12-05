# Apple — conditions de sortie et recette des achats
Date : 2026-12-03. Ce document est un plan de validation, pas une autorisation de déploiement.

## Constat vérifié
- Candidat iOS 1.0 (7) : archive signée, export réussi, 374 tests réussis, run 47119777659. Le conteneur charge https://mesgaranties.com ; le build 6 charge la préproduction.
- Le serveur Apple choisit un seul environnement via APPLE_STORE_ENVIRONMENT. En Sandbox, il exige le projet Supabase de préproduction et un compte autorisé. En Production, il refuse cette base. Ces protections doivent rester actives.
- Apple indique que son équipe App Review utilise le Sandbox, y compris les échanges serveur. Le contrat payant doit être actif : https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases
- Le contrôle des paramètres du Worker (run 47124422984) signale des paramètres manquants ou de type incorrect, dont la clé de service Supabase et les paramètres Apple. Aucun secret n'a été affiché.
- Le compte bancaire a été ajouté le 3 décembre, état Traitement en cours ; l'activation du contrat et la validation DSA restent à constater.

## Décision de conception proposée, non implémentée
Conserver la préproduction isolée pour les tests du build 6. Pour la revue du build de sortie, prévoir un parcours d'authentification de recette accessible depuis l'application publiée et un environnement de données isolé pour les comptes de revue. La conception doit être validée avant déploiement : aucune redirection vers une base de test sur la seule foi d'un paramètre URL, d'un en-tête ou d'une indication du client. L'identité de revue et l'environnement de transaction doivent être vérifiés côté serveur. Si cette architecture impose un changement natif, préparer un nouveau candidat uniquement après autorisation et validation du coût. Ne pas supprimer les protections existantes pour faire passer la revue.
Ne pas basculer le serveur de production en Sandbox global. Ne pas accorder de droits payants réels à partir d'une transaction Sandbox, même valide. Ne jamais associer le compte de revue à un foyer réel.

## Conditions avant activation du Sandbox isolé
1. Confirmer le contrat actif, créer le compte Apple Sandbox France et un compte Mes Garanties de recette distinct ; vérifier sa connexion.
2. Sur le Worker isolé seulement, configurer les secrets SUPABASE_SERVICE_ROLE_KEY, APPLE_STORE_PRIVATE_KEY, APPLE_STORE_NOTIFICATION_TOKEN, APPLE_SIGN_IN_CLIENT_SECRET ; renseigner APPLE_STORE_ISSUER_ID, APPLE_STORE_KEY_ID, APPLE_SIGN_IN_CLIENT_ID, STORE_REVIEW_USER_IDS. Vérifier les correspondances exactes avec le projet et le client OAuth. Ne pas exposer les valeurs ni les enregistrer dans GitHub.
3. Vérifier l'URL de base, le mode Sandbox et la liste des comptes autorisés par contrôle en lecture seule. Déclencher le workflow staging avec apple_sandbox uniquement après ces contrôles.
4. Ne pas utiliser un compte réel pour la suppression. Vérifier également l'enregistrement et le retrait du consentement IA sans consommation de crédits, puis la révocation Apple avec un compte jetable.

## Recette sur appareil et serveur
- Catalogue : les six identifiants attendus, prix et durées StoreKit corrects, absence de bouton d'achat si produit indisponible.
- Achat Sandbox Solo, puis restauration après déconnexion/reconnexion avec le même compte ; confirmer droit et durée côté serveur. Aucun débit réel.
- Annulation de la feuille d'achat, paiement en attente, changement de formule, renouvellement simulé, expiration, remboursement ; vérifier l'état de la réservation et des droits. Vérifier les notifications Sandbox et le refus des transactions étrangères.
- Contrôler qu'un compte non autorisé ne peut déclencher ni enregistrer une transaction Sandbox et que les comptes et fichiers de recette restent isolés des données réelles.
- Revoir le traitement des périodes de grâce si elles sont activées : le code actuel accorde l'accès au statut 1 seulement. Ne pas activer la grâce avant prise en charge du statut 4 et de sa date d'expiration.
- Sur la cible de sortie, prouver le parcours réel de revue Sandbox de bout en bout, y compris l'accès aux fonctions payantes, avec le compte fourni à Apple. Ce test n'a pas encore eu lieu.

## Blocage de soumission
Ne pas envoyer le build 7 tant que le site public ne correspond pas à la révision validée, que le contrat n'est pas actif et que la recette Apple n'est pas concluante. Vérifier les captures des achats, la confidentialité, les CGV, les identifiants de démonstration et la conservation de l'archive avec sa clé de déchiffrement. Toute soumission et tout déploiement de production restent soumis à une autorisation distincte.

## Activation contrôlée et récupération du candidat

- Le diagnostic du Worker a confirmé la destination Supabase de préproduction. Il a signalé quatre secrets et quatre identifiants absents ou d’un type inattendu. Renseigner d’abord la clé serveur du projet de préproduction et vérifier son accès à un compte fictif. Tester le consentement avant de saisir les paramètres Apple. Les valeurs sont à enregistrer uniquement dans les paramètres serveur du Worker `mes-garanties-staging`.
- Configurer `APPLE_SIGN_IN_CLIENT_ID` et `APPLE_SIGN_IN_CLIENT_SECRET` pour le même client que le fournisseur Apple de Supabase. Vérifier que la redirection de ce client pointe vers le callback du projet de préproduction. Ne pas réutiliser un secret correspondant uniquement au client de production.
- Renseigner les trois paramètres de l’API App Store, le secret de notification Sandbox et les UUID Supabase des comptes de recette. Configurer l’URL de notifications **Sandbox** uniquement, puis demander une notification de test depuis l’API Sandbox. Réserver la clé de signature iOS et la clé de révocation Apple à leurs usages respectifs.
- `APPLE_STORE_SANDBOX_ENABLED` doit être `true` côté Worker et `VITE_ENABLE_APPLE_PURCHASES` doit être `true` dans le site de recette. Le workflow les fixe à partir de la même activation manuelle. Un déploiement ordinaire rétablit les deux indicateurs à `false`. L’arrêt intervient côté serveur avant toute réservation, vérification ou écriture d’un achat Sandbox, ainsi qu’avant la recherche d’un abonnement depuis une notification.
- Le ZIP chiffré du build 7 contient `MesGaranties.ipa.cms`. Son SHA-256 est `0d7af03895d731b71a67303ea3813b5a0cf7d373b8c24d86bec2ff97a13b4505`. Le destinataire CMS est le certificat `Mes Garanties Staging IPA 2026-12-01`, série `441A713EF92658BA952FD7817D71B66ABC97CC36`. Le contrôle de récupération 47207572140 a déchiffré cet IPA, vérifié l’intégrité du ZIP interne, le bundle `com.mesgaranties.app`, la version `1.0` (7), l’URL HTTPS et la présence des fichiers de signature. SHA-256 de l’IPA `333b559368f233579d43f38240ace1074ad5832587ffb5f62fedfd127783da4c`. Conserver hors GitHub la copie de l’enveloppe de récupération chiffrée et conserver le `.p12` de signature d’origine dans son coffre.

## Critères d’acceptation sur l’iPhone de recette

| Essai | Résultat à constater |
| --- | --- |
| Consentement IA | Accorder dans Foyer → Mon compte, rouvrir l’application, constater le choix conservé, retirer, rouvrir et constater le retrait. Effectuer cet essai sans envoyer de justificatif à un fournisseur. |
| Révocation Sign in with Apple | Créer un compte applicatif de recette via un compte Apple autorisé à cet essai, puis supprimer ce seul compte fictif. Vérifier la réussite de la révocation auprès d’Apple et la disparition du compte et de la session sur Supabase. |
| Achat puis restauration | Acheter Solo mensuel avec la boutique Sandbox France, constater le droit et l’échéance sur le foyer fictif, puis restaurer après reconnexion avec le même compte applicatif. |
| Renouvellement puis résiliation | Vérifier le report de l’échéance au renouvellement. Arrêter ensuite le renouvellement, vérifier le maintien du droit jusqu’à l’échéance et sa disparition à l’expiration. |
| Remboursement | Utiliser une transaction d’essai distincte. Attendre la confirmation Sandbox et vérifier que le droit est retiré après vérification serveur de la transaction et de son état. |
| Tests de refus | Essayer avec un compte hors liste, une transaction rattachée à un autre compte et la configuration Sandbox désactivée. Constater le refus et l’absence de droit ajouté. |

## Parcours App Review et bascule à préparer

1. Reproduire la recette complète avec le build de préproduction et deux comptes distincts. Garder un compte de démonstration stable pour App Review et un compte jetable pour la suppression. Vérifier l’authentification, les fichiers de démonstration et les droits en se connectant à chaque compte.
2. Prévoir pour le candidat de sortie un accès explicite au site de revue isolé, indiqué dans les notes App Review avec les instructions et les identifiants privés du compte dédié. Utiliser une origine HTTPS fixe et contrôlée, distincte du site public. Le site de revue doit utiliser la même révision applicative et authentifier les comptes de revue dans leur propre projet Supabase. Les appels StoreKit passent par le pont natif de l’app. Leur preuve est vérifiée auprès d’Apple sur la cible Sandbox et ne crée des droits que dans la base de revue. Les sessions, fichiers, notifications et réservations des deux environnements restent séparés.
3. Le build 7 autorise actuellement `mesgaranties.com` et `www.mesgaranties.com` dans le conteneur. Un parcours vers une nouvelle origine nécessite une modification explicite de cette liste et un nouveau candidat signé. Un lien ouvert dans Safari ne suffit pas pour l’essai StoreKit. Valider le parcours depuis l’icône du candidat, la conservation de StoreKit et le retour vers l’application avant de retenir un build. Documenter l’accès de revue à Apple. Ne pas modifier le routage public pour simuler cette validation.
4. Préparer l’écart de schéma entre la production et la révision retenue à partir d’un relevé en lecture seule. Définir l’ordre des migrations et des secrets et valider sur une copie de recette le déploiement, puis le retour à la version web précédente. Prévoir des contrôles de connexion, consentement, abonnement, restauration, notifications et accès aux documents avant de changer la cible publique. Laisser le Sandbox et les droits de démo sur leur infrastructure isolée.
5. Attendre l’autorisation de déployer, puis l’autorisation distincte d’envoyer aux stores. Après une future bascule, vérifier la révision réellement servie par le site et le comportement du candidat signé, le retour arrière et l’absence de transactions Sandbox dans les abonnements réels. Préparer les captures des achats, les déclarations de confidentialité et les notes de revue avant soumission.

## Point de contrôle de la préproduction

- [Déploiement 47207099093](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47207099093) réussi sur le Worker isolé. Le Sandbox reste désactivé côté serveur. Les paramètres Supabase lus pendant ce déploiement indiquent Email activé, Google activé et Apple désactivé. Activer Apple sur le projet de préproduction avec le client OAuth et le callback correspondants avant l’essai de révocation.
- [Validation 47207099060](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47207099060) réussie, 378 tests. Les tests de consentement couvrent l’accord, la relecture, le retrait et l’isolement entre comptes. La vérification hébergée requiert une session de recette et la clé serveur Supabase de préproduction. L’essai de révocation réel nécessite aussi le fournisseur Apple de préproduction.
- [Contrôle 47207572140](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47207572140) réussi, à partir de l’archive existante et avec un runner Linux standard.
- La clé d’importation Android active a été comparée au certificat signé présent dans l’AAB code 2 archivé. Le SHA-256 est identique. Ce jalon est indépendant de la recette Apple.


## Point de reprise — 4 décembre 2026 à 00h23 (heure de Paris)

- Le contrôle App Store Connect 47226046046 a réussi en lecture (HTTP 200), mais aucune URL de notification Sandbox n'était renseignée.
- Le run 47226575409 a créé le secret de notification dans le Worker isolé et a vérifié la réponse de son endpoint (acceptation du secret avec corps vide, refus sans secret). L'enregistrement de l'URL via PATCH /v1/apps/{id} a ensuite échoué avec HTTP 405. Aucune URL Apple n'a été confirmée comme enregistrée. Ne pas relancer ce workflow à l'identique.
- Reprendre dans l'interface officielle : Apps → Mes Garanties → Informations sur l'app → Notifications du serveur App Store → URL du serveur Sandbox → Configurer l'URL → Version 2 → Enregistrer. Documentation : https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications/
- Le secret créé précédemment n'est pas récupérable en clair depuis la liste des bindings Cloudflare. Si sa valeur n'a pas été conservée de manière sécurisée, générer un nouveau secret aléatoire sur le Worker de préproduction uniquement et configurer l'URL correspondante dans la console Apple. Ne jamais afficher le secret ni l'URL complète dans un journal ou un document public. Vérifier avant toute rotation qu'aucune URL Sandbox n'a été enregistrée entre-temps. Ne pas modifier l'URL de production. Vérifier ensuite une notification TEST via App Store Server API Sandbox quand les clés nécessaires sont configurées.
- Android : selon le dernier bilan Work, AAB code 2 accepté et enregistré en brouillon Alpha, code 1 encore distribué. France et Algérie conservées. Un compte autorisé, zéro adhésion constatée à ce moment. Le contrôle final de la file Alpha a été interrompu ; recontrôler le statut avant toute action, sans présumer un envoi pour examen ni un départ du délai de 14 jours.
- Banque, contrat et DSA : statuts à lire dans la console authentifiée ; ne pas déduire leur activation du succès de la connexion API.


## Point de contrôle — 4 décembre 2026

- Google Play accepte le code 2 et les notes françaises dans la file Alpha. La vue d’ensemble affiche explicitement deux modifications non envoyées, la version 2 (1.0) et l’ajout de l’Algérie à Alpha. L’envoi groupé nécessite une autorisation couvrant ces deux éléments. La France et l’Algérie sont ciblées dans les réglages, mais l’ajout de l’Algérie est encore en attente. Aucun changement de production n’apparaît dans ce groupe.
- Le tableau de bord Google Play affiche zéro adhésion. Le lancement du délai de 14 jours exige au moins 12 adhésions effectives et continues. Un compte ajouté à la liste sans adhésion ne compte pas.
- Les trois produits Google Play ont été créés avec les identifiants attendus par le code. Leur disponibilité est nulle tant qu’aucun forfait n’est actif. La console a refusé la sauvegarde d’un forfait sans prix. La politique de prix actuelle ne permet pas de renseigner les montants dans cette session.
  
  | Produit | ID Google Play | Identifiants des forfaits à préparer |
  | --- | --- | --- |
  | Solo | `solo` | `monthly` (mensuel), `yearly` (annuel) |
  | Famille | `famille` | `monthly` (mensuel), `yearly` (annuel) |
  | Titane Pro | `titane` | `monthly` (mensuel), `yearly` (annuel) |

- App Store Connect ouvre l’écran de connexion dans le navigateur partagé. Aucune nouvelle observation bancaire, contractuelle ou DSA. Le dernier contrôle authentifié par API a montré zéro compte Sandbox et une URL Sandbox vide, avant le refus de l’écriture. Examiner d’abord l’état actuel de ces deux champs dans l’interface et conserver séparément les paramètres de production.

### Séquence de recette et de sortie

1. Relever dans App Store Connect les statuts du contrat, de la banque et du DSA ainsi que les demandes complémentaires, si présentes. Dans le projet Supabase de préproduction seulement, provisionner un compte de revue stable et un second compte jetable. Préparer un compte StoreKit Sandbox France distinct.
2. Configurer le client Sign in with Apple de préproduction avec son callback Supabase. Configurer le Worker isolé et vérifier qu’il utilise les identifiants de ce même client pour la révocation. Utiliser uniquement des clés et comptes de recette compatibles avec la destination isolée. Contrôler connexion, consentement IA enregistré puis retiré et suppression/révocation avec le compte jetable.
3. Vérifier dans l’interface Apple que le champ Sandbox est encore vide avant de remplacer le jeton non récupérable du Worker. Générer et conserver le remplacement dans un coffre, le renseigner dans le Worker isolé puis enregistrer le récepteur dans le champ Sandbox, version 2. Contrôler un événement TEST d’Apple et les rejets sans jeton. Laisser le réglage de production intact.
4. Activer les achats seulement sur le déploiement Sandbox isolé avec les UUID autorisés. Exécuter avec un appareil de recette les scénarios du tableau, vérifier la conservation des droits après restauration et leur retrait après expiration ou remboursement, puis tester le refus d’une identité non autorisée.
5. Mettre en œuvre puis valider l’accès du candidat iOS à l’origine de revue isolée **dans** le conteneur natif. Vérifier que cette navigation n’accorde aucun droit avant authentification et ne transfère aucun cookie, jeton ou identifiant de foyer du site public. Le serveur Sandbox doit vérifier l’environnement et le rattachement de la transaction avant toute attribution. Le parcours de revue reste un test bloquant pour le choix du candidat de sortie.
6. Épingler la révision Git validée, le diff des migrations et les paramètres de déploiement. Préparer la synchronisation avec Lovable en lecture seule et comparer les révisions servies. Préparer le retour au déploiement précédent et le traitement des migrations irréversibles séparément. Effectuer un dernier passage sur les captures des achats, la confidentialité, les CGV, les identifiants de revue et les statuts Apple, puis attendre l’autorisation distincte pour chaque bascule ou envoi.

## Statuts confirmés en console — 4 décembre 2026

- App Store Connect affiche le compte bancaire et le contrat Paid Apps Agreement actifs. Les formulaires fiscaux américains restent actifs. DSA affiche `In Review`. DAC7 affiche `Missing Info` et demande si une des apps propose des prestations personnelles. Aucune déclaration n'a été signée ni envoyée.
- Le formulaire Apple Sandbox Server URL est accessible et vide. Aucun compte de test Sandbox n’est présent. Le formulaire de création permet de choisir France. Il requiert une adresse distincte de tout compte Apple et un mot de passe à saisir directement par le titulaire. Le remplacement du jeton de notification doit être conservé de façon privée, puis renseigné dans le Worker isolé et dans le champ Apple Sandbox V2. Aucun réglage de production n’a été modifié.
- Google affiche les deux seules modifications autorisées sous `Modifications en cours d’examen` sur Tests fermés – Alpha : code 2 (1.0) et ajout de l’Algérie. France et Algérie sont ciblées. La liste existante est toujours cochée, avec un compte autorisé et zéro adhésion effective. Les quatorze jours n’ont pas commencé.
- Les formulaires Solo mensuel et Famille mensuel ont affiché respectivement 2,99 et 4,99 EUR TTC pour la France seule. Google a refusé les deux sauvegardes avec `Impossible d’enregistrer vos modifications`, sans détail. Aucun forfait n’a été activé. Vérifier le profil de paiement et faire préciser le refus avant une nouvelle tentative groupée.
- Conditions bloquantes Apple : validation DSA pour la distribution UE, compte et configuration Sandbox, notification V2, démonstration et parcours App Review isolé depuis le candidat de sortie. Avant commercialisation : terminer les forfaits Android inactifs et vérifier les résultats de la recette. Les améliorations produit hors des obstacles de sortie sont reportées.

### Avancement vérifié — 4 décembre 2026

- DAC7 est actif et le compte Sandbox France figure dans App Store Connect. Le DSA reste en cours d’examen. Reprendre directement le raccordement des notifications Sandbox V2 et la recette, sans recréer de compte ni modifier la production.
- Google a approuvé la version 2 (1.0) pour le test fermé Alpha. La piste est active et la version est disponible pour les testeurs autorisés. Le compteur affiche 0 adhésion effective. Les liens officiels affichés sont https://play.google.com/apps/testing/com.mesgaranties.app pour rejoindre et https://play.google.com/store/apps/details?id=com.mesgaranties.app pour installer.

### Notifications Sandbox V2 vérifiées — 4 décembre 2026

- Le [contrôle 47321756860](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47321756860) a lu dans Apple l’URL Sandbox V2 enregistrée, confirmé l’origine Worker et la base Supabase isolées, puis validé l’acceptation du jeton et le rejet d’une requête sans jeton. L’exécution n’a écrit aucun paramètre et n’a déclenché aucun achat. Ce résultat valide le raccordement. Il ne valide pas encore la livraison d’une notification TEST émise par Apple.
- Sept paramètres du Worker n’ont pas le type ou la présence attendus : `SUPABASE_SERVICE_ROLE_KEY`, `APPLE_STORE_PRIVATE_KEY`, `APPLE_STORE_ISSUER_ID`, `APPLE_STORE_KEY_ID`, `STORE_REVIEW_USER_IDS`, `APPLE_SIGN_IN_CLIENT_ID` et `APPLE_SIGN_IN_CLIENT_SECRET`. Utiliser le projet Supabase de préproduction et la clé In-App Purchase Apple. Valider le compte de recette avant l’activation et le test de l’autorisation. Les paramètres Sign in with Apple sont nécessaires pour le parcours OAuth et le test de révocation.

### Récupération du premier achat Solo Sandbox — 4 décembre 2026

- Le Worker isolé présentait les bindings Apple et Supabase requis pour la vérification des achats, un projet de revue identique au projet de préproduction et une liste de comptes de recette non vide. Le mode était Sandbox et `APPLE_STORE_SANDBOX_ENABLED` valait `false`. Cette valeur bloque l’appel à Apple lors de la restauration. Le réglage est passé à `true` uniquement sur `mes-garanties-staging` et a été relu après déploiement. Un futur déploiement ordinaire rétablira `false` ; utiliser explicitement le mode Sandbox du workflow lors d’un déploiement qui doit maintenir la recette.
- La lecture Supabase de préproduction a montré une réservation Solo mensuel non résolue, une formule Gratuit et aucun droit Apple enregistré pour la période contrôlée. La réservation avait déjà été créée : l’origine du premier échec après paiement n’est pas établie. Les journaux historiques du Worker étaient désactivés et aucun droit n’a été attribué manuellement.
- Restaurer une fois sur l’appareil avec les comptes Apple et Mes Garanties utilisés pour l’achat. Vérifier ensuite la ligne de droit et le plan en base. Pour les euros, le binaire affiche le prix natif StoreKit ; vérifier la boutique France du même compte après la restauration et ne pas réinterpréter un prix USD.

### Restauration du 4 décembre 2026 à 13 h 27 (Paris)

- Les traces API de Supabase montrent les lectures du foyer et de l’état du checkout en HTTP 200 autour de 13 h 27. La réservation `solo.monthly` est ouverte, son acheteur est propriétaire du foyer et figure dans la liste Sandbox autorisée. Zéro droit Apple pour le foyer, formule Gratuit. Aucun identifiant personnel ni résultat de transaction n’a été consigné.
- Aucun journal Cloudflare historique disponible pour cet essai. La date de compatibilité était 2026-12-01 et le flag `fetch_redirect_error` manquait, alors que le code de vérification impose `redirect: 'error'`. Avant le 22 décembre, Cloudflare requiert le flag explicite. Le [correctif 47335198612](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47335198612) a rétabli le flag sur `mes-garanties-staging` sans modifier la date ou les bindings, puis revérifié le récepteur Sandbox V2. Le tableau Cloudflare confirme le flag présent, le Sandbox actif et les journaux applicatifs activés sans journalisation des invocations ni traces.
- La reprise normale via StoreKit est nécessaire pour confirmer le statut HTTP Apple, la correspondance `appAccountToken` et l’enregistrement du droit. Aucun achat ni écriture manuelle effectués. Si cette reprise échoue, relever le nouveau code d’erreur côté Worker et vérifier le droit en lecture seule avant une autre tentative.

### Solo Sandbox confirmé — 4 décembre 2026 à 13 h 34 (Paris)

- Sur TestFlight build 6, Apple affiche « Vous êtes déjà abonné », Solo Mensuel à 2,99 €, et le foyer affiche Solo. La fenêtre indique qu’il s’agit d’un achat de test sans facturation.
- À 13:34:36, Supabase préproduction a enregistré le droit Apple Solo actif pour le propriétaire (HTTP 200). L’échéance enregistrée est le 5 décembre vers 13 h 13 à Paris. Le parcours serveur a accepté la vérification Apple et la liaison au compte propriétaire. Aucune attribution manuelle.
- La procédure de rapprochement a répondu HTTP 204 à 13:34:36, mais la réservation Solo mensuel reste ouverte. La procédure ne clôture que les réservations qui satisfont à ses contrôles, notamment l’antériorité de la réservation par rapport à la date d’achat vérifiée. Le prédicat exact qui n’a pas concordé n’a pas été établi. Ne pas clôturer à la main ni affaiblir ces contrôles. Le droit effectif Solo est indépendant de cette réservation restante.

### Recette des abonnements Apple après la confirmation de Solo

Solo mensuel reste le compte témoin actif sur le build 6. Conserver son achat et son historique. Utiliser un autre compte Mes Garanties autorisé et un autre compte Sandbox France pour les achats complémentaires et les changements de formule. Vérifier les prix sur la page Tarifs et sur la feuille de confirmation StoreKit. La devise affichée vient de la boutique Apple du testeur.

| Offre | Produit Apple | Prix France attendu | Appareil |
| --- | --- | --- | --- |
| Solo mensuel | `com.mesgaranties.app.solo.monthly` | 2,99 € | Activation et prix Apple vérifiés à 13 h 34 sur le build 6 |
| Solo annuel | `com.mesgaranties.app.solo.yearly` | 24,99 € | À tester |
| Famille mensuel | `com.mesgaranties.app.famille.monthly` | 4,99 € | À tester |
| Famille annuel | `com.mesgaranties.app.famille.yearly` | 44,99 € | À tester |
| Titane mensuel | `com.mesgaranties.app.titane.monthly` | 9,99 € | À tester |
| Titane annuel | `com.mesgaranties.app.titane.yearly` | 99,99 € | À tester |

- Dans la version candidate, la synchronisation envoie également les transactions StoreKit vérifiées encore inachevées. En restauration explicite, elle vérifie aussi la dernière transaction de chacune des six offres. Cela couvre les reçus expirés ou révoqués absents des droits actifs. Confirmer sur le prochain build signé que les restaurations répétées ne créent aucun achat ni droit supplémentaire.
- Sur le compte séparé, tester le passage à une formule supérieure, la baisse de formule et le changement de durée via la gestion Apple. Comparer le plan effectif et l'échéance au statut Apple au moment du changement, puis après renouvellement. Arrêter le renouvellement sur ce même compte séparé, vérifier que le droit reste actif jusqu'à l'échéance indiquée, puis que le foyer revient à Gratuit après expiration.
- Côté réservation, l'enregistrement de Solo est confirmé. La clôture de la réservation initiale suppose encore une date d'achat renvoyée par Apple qui concorde avec l'ouverture de cette réservation. La restauration élargit la sélection de reçus vérifiables. Elle ne modifie ni les dates de rapprochement ni les garde-fous contre les doubles abonnements.
- Validation locale du 4 décembre : 22 tests ciblés réussis, notamment les six identifiants, les états au renouvellement et à l'expiration, et la déduplication d'une restauration. Compilation Swift et validation sur appareil du changement natif encore à faire.

### Rapprochement Apple déterminé par l'achat vérifié

La date d'un renouvellement ne prouve pas l'achat lié à une réservation. Le serveur utilise la date de la transaction marquée PURCHASE par Apple. Quand la dernière transaction est un renouvellement ou ne prouve pas l'achat et qu'une réservation Apple est toujours ouverte, le serveur interroge le reçu initial via l'API Apple. Il exige la même transaction d'origine, le même produit, le même environnement et le même compte. La procédure SQL continue de refuser un achat antérieur à la réservation. Un échec de cette preuve ne retire pas un droit Apple déjà enregistré.

Les 24 tests ciblés et le contrôle TypeScript passent. La réservation existante n'a pas été modifiée. Il reste à exécuter ce chemin sur la préproduction et à vérifier la clôture automatique en base. Conserver le Solo témoin. La compilation et le test iOS de la récupération StoreKit restent à faire sur un seul candidat après regroupement des correctifs.

### Vérification de sortie après déploiement du rapprochement

- Le [déploiement 47337888193](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47337888193) a installé le rapprochement sur `mes-garanties-staging` avec le Sandbox autorisé et validé les actifs web servis. Le déclencheur ponctuel a été retiré. Le prochain essai sur le build 6 doit vérifier en lecture seule le droit Solo puis la clôture de la réservation. Conserver le même achat et les mêmes comptes.
- La [vérification du catalogue France 47337679510](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47337679510) a été refusée par Apple avec HTTP 403. Les prix existants n'ont pas changé. Solo mensuel à 2,99 € reste confirmé sur TestFlight. Vérifier les cinq autres dans une session App Store Connect autorisée.
- GitHub répertorie `macos-26-intel` parmi ses runners macOS standards pour dépôts publics. Vérifier la cible du candidat et le parcours de revue isolé avant l’unique compilation. Conserver `upload_to_testflight=false` et la publication manuelle. Le compte de démo à saisir pour App Review est distinct du compte StoreKit Sandbox. Valider son accès au foyer fictif et au parcours d’abonnement dans le candidat. Joindre les six abonnements à la première version qui les soumet à l’examen, après autorisation de soumettre.

### Restauration confirmée le 4 décembre 2026 à 13 h 54 (Paris)

- Le droit Solo a été revérifié et actualisé à 13:54:39. Le rapprochement Supabase a répondu HTTP 204 sans clôturer la réservation : la ligne encore ouverte date de 13:34:12, postérieure à l'achat Solo déjà effectué. L’échéance Apple affichée en base est le 5 décembre à 13:13:19. Ce résultat valide la restauration et préserve le contrôle qui empêche d'utiliser un achat antérieur pour effacer une réservation plus récente.
- Avant d'ouvrir une nouvelle réservation Apple, l'application vérifie désormais les transactions déjà présentes dans StoreKit. Elle récupère l’accès s'il y a déjà un abonnement valide et n'ouvre pas le paiement si la vérification d'une transaction existante est indisponible. Aucun droit ni aucune réservation historique n'a été modifié manuellement. 26 tests ciblés et TypeScript passent. Aucun nouveau test sur ce Solo requis avant les autres vérifications de publication.

### Catalogue France et état de la fiche iOS vérifiés dans la console

- Dans les prix actuels Apple pour la France et la devise EUR : Solo 2,99 €/mois et 24,99 €/an ; Famille 4,99 €/mois et 44,99 €/an ; Titane Pro 9,99 €/mois et 99,99 €/an. Les six offres sont en préparation. Aucun tarif modifié.
- Banque, contrat Paid Apps et DAC7 actifs. DSA toujours en cours d’examen. La version 1.0 est réglée sur publication manuelle et référence le build 3. Des identifiants de revue et des notes sont renseignés ; leur fonctionnement sur le prochain candidat n’a pas été vérifié. Les six offres présentent un champ de capture de revue à compléter. Le parcours isolé de revue et les captures réelles restent nécessaires avant soumission.
- Le [déploiement 47339495968](https://github.com/FoulquierFlorent/Mes-Garanties/actions/runs/47339495968) a validé en préproduction la protection contre les nouvelles réservations quand un achat Apple actif existe déjà. Le déclencheur ponctuel a été retiré. Aucun iOS compilé ou envoyé durant cette intervention.

### Préparation de la revue — 4 décembre, après 15 h 42 (Paris)

- Les six captures de revue des abonnements sont enregistrées dans App Store Connect, dont les cinq fournies dans le ZIP et Solo Mensuel vérifiée séparément. La sélection des abonnements pour la première soumission attend le build final et l’autorisation. Les captures commerciales d’iPhone sont conservées. Les captures iPad exigent un iPad ou un simulateur iPad.
- Préproduction : `google-review@mesgaranties.com` existe, son adresse est non confirmée et il n’a aucun foyer ni appartenance à un foyer. Son ancien mot de passe doit être remplacé via le parcours de récupération autorisé. Le site public et l’URL de préproduction utilisent des projets Supabase distincts ; les identifiants de préproduction ne démontrent pas la connexion au site public. Aucun compte n’a été créé en production.
- Le droit Solo a encore été vérifié en base à 15:27:12. La réservation ouverte à 13:34:12 est postérieure à l’achat de référence et reste protégée par les tests de correspondance. Aucun renommage, attribution de droits ou effacement manuel.
- Le candidat démarre sur le site public. Le lien strict `com.mesgaranties.app.review://open`, à expliquer dans les notes Apple, ouvre l’écran de connexion de l’environnement isolé dans le conteneur natif. Aucun paramètre ni jeton ne peut être transporté par le lien. Le projet de données, l’origine web, les sessions et les droits Sandbox restent distincts. La configuration et le workflow ont été contrôlés localement. Un essai iOS sur appareil est nécessaire. Le compte séparé doit avoir un foyer fictif et figurer dans l’autorisation Sandbox uniquement après sa validation.
- Google Play : code 2 disponible sur Alpha, 0 adhésion effective constatée. Le délai démarre avec 12 adhésions simultanées et continues. Conserver la piste et les testeurs existants.
- Validation locale du candidat : TypeScript, parsing YAML et quatre cas de configuration ont réussi (lancement public, revue isolée, préproduction ordinaire, refus d’un mélange des paramètres). Le workflow reste manuel sans téléversement par défaut. La compilation Swift sur runner standard et le parcours de revue sur appareil restent à exécuter.
- Google demande encore la validation du virement bancaire inférieur à 0,25 €, attendu vers le 1er décembre. Le titulaire doit consulter BoursoBank et renseigner le montant exact. Le profil marchand non validé est un blocage de commercialisation ; la cause du refus générique de sauvegarde des forfaits n’est pas encore démontrée.
- La sélection de la liste de testeurs de licence est préparée mais non enregistrée. Google signale que le réglage affecte toutes les applications du compte. Le contrôle automatique a bloqué une navigation pendant la confirmation de cette modification. Conserver la liste et la piste Alpha actuelles.

## Préparation de la bascule des abonnements en production

Le relevé du 4 décembre 2026 dans le projet Lovable publié situe la production à 0024. Les 25 empreintes SHA-256 et horodatages du journal Drizzle correspondent aux fichiers 0000 à 0024. Les signatures et corps de quatre fonctions de gestion du foyer et les quatre politiques modifiées par 0025 ont été comparés sur une reconstitution locale de ce point de départ.

| Ordre | Migration | Effet attendu |
|---|---|---|
| 1 | 0025_apple_household_entitlements | Validation des droits Apple et calcul de la formule effective |
| 2 | 0026_google_play_household_entitlements | Droits Google et calcul commun aux deux boutiques |
| 3 | 0027_free_inventory_pdf | Quota mensuel de l’export PDF gratuit |
| 4 | 0028_store_purchase_eligibility | Vérification de l’éligibilité d’un foyer à un achat |
| 5 | 0029_store_checkout_reservations | Réservation des achats et rapprochement des confirmations |
| 6 | 0030_store_checkout_late_confirmation | Traitement des confirmations tardives et des réservations expirées |
| 7 | 0031_household_item_access | Appliquer les droits des membres actuels aux fiches, pièces et photos du foyer |

La recette a utilisé PostgreSQL 17.11, le lecteur de migrations et le dialecte PostgreSQL Drizzle 0.45.4 du projet, via un adaptateur local sans connexion réseau. Les rôles et fonctions de base Auth/Storage étaient simulés. Une seconde recette avec le pilote postgres-js a appliqué les sept migrations 0025 à 0031 depuis le même historique. Le passage de 25 à 32 entrées a conservé le foyer fictif, son membre et son objet. Les quatre nouvelles tables ont la sécurité par ligne activée. La seconde exécution a appliqué zéro migration.

**Avant toute autorisation de production.** Relever à nouveau le dernier identifiant, l’horodatage et les empreintes des migrations sur le projet publié. En cas d’écart, recalculer la liste à appliquer. Identifier une sauvegarde restaurable et la version web actuellement déployée. Vérifier la disponibilité des clés serveur des deux boutiques dans le coffre de production. Les valeurs des clés restent dans le coffre. Vérifier séparément la réception des notifications et les transactions de test sur la préproduction.

**Ordre de bascule proposé.** Après autorisation, appliquer les sept migrations avec le mécanisme de migration du projet. Contrôler le journal et les droits des rôles. Déployer ensuite la version web validée avec le projet Supabase de production. Apple utilise APPLE_STORE_ENVIRONMENT=Production et les clés serveur APPLE_STORE_ISSUER_ID, APPLE_STORE_KEY_ID et APPLE_STORE_PRIVATE_KEY. Pour Google, vérifier GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL, GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY, GOOGLE_PLAY_ACCOUNT_REFERENCE_KEY et les paramètres Pub/Sub de la route /api/google-play/notifications. La route /api/apple/notifications nécessite également sa configuration propre. Le Sandbox et les comptes de revue restent sur la préproduction. Activer les paiements clients et serveur après contrôle de la correspondance des six produits ou forfaits, des prix, des droits et des notifications.

**Si la bascule échoue.** Suspendre les nouveaux achats. En cas d’échec avant la validation de la transaction Drizzle, vérifier que le journal est toujours à 0024 avant une nouvelle tentative. Après validation SQL, conserver les tables de droits et réservations, remettre la version web précédente et maintenir le traitement contrôlé des notifications en attente. Toute restauration de base nécessite de préserver et rapprocher les transactions postérieures à la sauvegarde. Documenter les événements en attente avant de réouvrir les achats.
