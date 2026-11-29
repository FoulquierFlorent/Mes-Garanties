# Mes Garanties — Bilan des corrections et audit TestFlight

## Résultat

Les espaces de sécurité iOS sont centralisés, les icônes et écrans de démarrage utilisent le logo officiel et le badge client est masqué. Aucun envoi TestFlight, aucune compilation GitHub Actions et aucune publication du site ou des stores n’ont été déclenchés.

La préparation est améliorée, mais la conformité Apple et les fonctions natives ne sont pas déclarées entièrement validées : la connexion Apple et les essais physiques restent à terminer.

## Corrections effectuées

### Espaces de sécurité

- Activation de `viewport-fit=cover` uniquement dans le conteneur iOS, avant affichage. Les navigateurs ordinaires et Android gardent leur consigne d’écran existante.
- Correction d’un doublon de la balise viewport observé pendant les essais avec React 19 ; une seule consigne reste présente.
- Variables communes fondées sur `env(safe-area-inset-top/bottom/left/right, 0px)` ; aucun décalage propre à un modèle d’iPhone.
- Tout l’en-tête est placé sous la zone native ; sa hauteur et ses espaces intérieurs existants restent conservés.
- Protection du bas des pages, des actions collantes, des fenêtres, panneaux, menus, listes de sélection, notifications et écrans hors connexion.
- Les fenêtres sont limitées à la partie sûre de l’écran. La fenêtre assurance conserve ses commandes de retour/fermeture hors du contenu défilant.
- `ios.contentInset: "never"` explicite dans Capacitor : WKWebView n’ajoute pas un deuxième espace. Ce comportement était déjà la valeur par défaut de Capacitor 7 ; le CSS devient l’unique responsable des espaces.

### Identité visuelle

- Logo officiel fourni : PNG carré 1254 × 1254, couleurs et proportions conservées, sans création d’un nouveau logo.
- Icône iOS : 1024 × 1024, RGB opaque ; trois images de démarrage remplacées.
- Android : icônes classiques, rondes et premiers plans adaptatifs des cinq densités remplacés ; onze images de démarrage remplacées. Les premiers plans adaptatifs sont centrés dans leur zone protégée.
- Web : favicon 64 px, icône Apple 180 px, icônes 192/512 px et manifeste déclarés. Ancien favicon Lovable supprimé.
- Aucun service hors connexion supplémentaire n’a été ajouté par le manifeste.
- Le logo textuel de l’en-tête, les couleurs, les polices et l’organisation des pages ne sont pas refondus.

### Badge et démarrage natif

- Réglage officiel « masquer le badge » activé et relu comme actif. Aucun lien visible « Edit with Lovable » trouvé sur l’accueil publié. La disparition sur chaque page privée du conteneur physique reste à confirmer.
- L’écoute du bouton Retour matériel, propre à Android, n’est plus enregistrée sur iOS. Le comportement Android est conservé ; deux tests couvrent l’initialisation des deux plateformes.
- La mention juridique de Lovable dans la politique de confidentialité est conservée : ce n’est pas une décoration et la masquer fausserait l’information sur le prestataire.

## Connexions : état vérifié et décisions

- E-mail/mot de passe et Google : activés dans les réglages consultés ; interfaces et identifiants conservés.
- Apple : désactivé dans les réglages consultés ; aucun bouton non fonctionnel ajouté.
- Deux comptes ont une identité Lovable. Un seul possède aussi une autre identité : enlever maintenant le bouton pourrait priver l’autre compte de son accès. Le bouton et le fournisseur sont donc conservés.
- Une adresse en `privaterelay.appleid.com` ne prouve pas que l’application propose déjà Apple : elle peut être l’adresse d’un compte connecté autrement.
- Les domaines `mesgaranties.com` et `www.mesgaranties.com` sont dans la liste des retours autorisés. Aucun schéma de retour natif iOS ni droit de lien universel n’a été trouvé dans les fichiers examinés.
- Le code ouvre Google dans le navigateur système, mais l’ouverture de ce navigateur ne constitue pas, à elle seule, un parcours OAuth iOS complet. Son stockage de session peut être distinct de WKWebView ; la réception du retour et la restitution de session restent à vérifier/corriger avant de déclarer Google ou Apple validés sur iPhone.

### Marche à suivre pour Apple

1. Dans Lovable, ouvrir **Cloud → Utilisateurs → Paramètres d’authentification → Méthodes de connexion → Apple**. L’option gérée évite de fournir une clé Apple personnelle ; elle n’a pas été activée pendant cette intervention.
2. Si vous préférez que votre propre identité Apple Developer apparaisse, choisir les identifiants personnels : créer un **Services ID** avec Sign in with Apple, lié à l’identifiant de l’application, puis une clé Sign in with Apple. Les identifiants et le retour exact doivent venir du formulaire Cloud, jamais être inventés. La clé App Store Connect existante ne remplace pas cette configuration.
3. Configurer et implémenter un retour natif sécurisé, avec validation de la session avant d’ouvrir les pages connectées ; vérifier le renouvellement et le retour après fermeture du navigateur système.
4. Ajouter le bouton officiel Apple, de taille équivalente à Google, uniquement lorsque le fournisseur et le parcours fonctionnent.
5. Ne pas fusionner des comptes sur la base d’un e-mail saisi ou d’une adresse privée Apple. Pour rattacher un accès à un compte existant, partir d’une session authentifiée et d’une liaison d’identité vérifiée.
6. Compléter la suppression de compte par la révocation de l’autorisation Apple. Avec l’option gérée, le parcours officiel utilise `/~oauth/apple/revoke` après suppression et déconnexion, avec un retour autorisé et une possibilité de réessayer.
7. Pour retirer Lovable, faire d’abord ajouter et tester un autre accès au compte qui en dépend exclusivement, avec l’accord de son titulaire. Ne pas recréer son compte ni déplacer ses données.

## Audit Apple ciblé

- **Règle 4.8** : Google implique une option équivalente limitant les données, permettant de garder l’e-mail privé et excluant l’exploitation publicitaire sans consentement. Aucune exemption évidente ne correspond à Mes Garanties ; Apple est la solution recommandée. E-mail/mot de passe seuls ne satisfont pas ces trois critères lorsque Google est proposé.
- **Règle 4.2** : le calendrier, les justificatifs, les garanties et les exports apportent une utilité réelle ; le navigateur encapsulé et l’absence d’accès hors connexion restent des risques d’appréciation. La présence de Capacitor ne garantit pas l’acceptation.
- **Achats numériques** : aucun achat intégré ni paiement actif trouvé dans le code examiné. Les droits premium et tarifs restent inchangés. Avant d’activer des abonnements iOS, préparer les achats intégrés, la restauration et la vérification des droits ; les exceptions de paiement externe dépendent du pays et des conditions Apple, elles ne sont pas supposées applicables.
- **Suppression** : action autonome et confirmation présentes ; aucun compte réel n’a été supprimé pour cet audit. Le code protège les objets de foyers partagés. La révocation Apple manque tant que cette connexion n’est pas intégrée.
- **Pages légales/support** : accessibles et examinées, aucune modification. Les CGU mentionnent l’absence de paiements actifs et les droits sur les documents importés. Une licence technique d’hébergement et une clause de propriété intellectuelle plus explicite restent à faire examiner juridiquement.
- **Confidentialité** : le manifeste iOS actuellement présent déclare les motifs `CA92.1` (UserDefaults) et `C617.1` (horodatage des fichiers), et est référencé dans les ressources Xcode. Sa liste vide de données collectées ne signifie pas que l’app ne collecte rien : la déclaration App Store Connect doit refléter comptes, documents et données effectivement enregistrés.
- Les délais annoncés de purge des sauvegardes et de conservation du support ne sont pas prouvés par cet audit de présentation ; ils doivent être confirmés séparément.

Références : [Règles Apple](https://developer.apple.com/app-store/review/guidelines/), [manifestes du plugin Filesystem](https://capacitorjs.com/docs/apis/filesystem).

## Fonctions natives : limites et priorités

**Présent dans le code, non validé physiquement :** sélection de photos/caméra par les champs de fichiers, ajout de PDF, consultation par URL temporaire, export vers le cache natif et partage système, autorisations caméra/photothèque dans Info.plist, reprise de session via le stockage existant, écran hors connexion.

**Non essayé sur iPhone :** autorisations et refus, caméra, photothèque, PDF réellement ouvert, panneau de partage, navigateur externe, clavier natif, reprise après fermeture, Google et retour OAuth. Les vérifications en navigateur ne remplacent pas ces essais.

**Fonctions nouvelles auditées, non développées :**

1. Priorité publication : connexion Apple/retours et essais natifs complets.
2. Priorité d’usage : notifications locales d’échéance et numérisation native.
3. Ensuite : export vers le calendrier Apple.
4. Après étude de sécurité : Face ID/Touch ID et consultation hors connexion limitée, avec protection des informations et gestion de la déconnexion.

## Tests et fichiers

- **161 tests réussis sur 38 fichiers**, dont deux nouveaux tests du démarrage Capacitor.
- **132 contrôles de pages** : iPhone classique, encoche, Dynamic Island, iPad, paysage, navigateur mobile/bureau et Android simulé.
- Pages publiques, connexion/inscription, calendrier, liste, foyer, carnet, affaires classées, espaces membres et fiche objet contrôlés ; ouverture/fermeture de l’ajout et du dossier assurance, saisie sans enregistrement, commandes basses et menu d’options vérifiés.
- Aucun débordement horizontal détecté dans les pages contrôlées ; en-tête protégé avant/après défilement ; aucune erreur d’exécution dans cette simulation. Les plugins natifs y sont neutralisés : ce n’est pas un essai WKWebView réel.
- **34 images générées contrôlées**, manifeste résolu, images web servies ; dernier contrôle de compilation de l’aperçu : OK.

Fichiers principaux : `src/styles.css`, `src/routes/__root.tsx`, `src/components/SiteHeader.tsx`, `src/hooks/use-safe-area.ts`, les fenêtres/menus partagés `src/components/ui/{dialog,alert-dialog,sheet,drawer,popover,dropdown-menu,select}.tsx`, `src/components/OfflineBanner.tsx`, `src/components/ItemWarrantyDetails.tsx`, `src/routes/_authenticated/app.tsx`, `src/lib/capacitor-bridge.ts`, `src/test/capacitor-bridge.test.ts`, `capacitor.config.ts`, les deux pages `capacitor-fallback`, les images dans `ios/App/App/Assets.xcassets` et `android/app/src/main/res`, les icônes et manifeste dans `public`, le pointeur de logo dans `src/assets/brand`, `AGENTS.md` et `roadmap.md`.

## Mise à disposition et protection de l’existant

- **Mise à jour du site nécessaire** pour le CSS, le viewport iOS, les fenêtres, le correctif du pont natif et les icônes web : la version TestFlight charge `https://mesgaranties.com`.
- **Nouvelle compilation iOS nécessaire** pour voir les nouvelles icônes et images de démarrage, et intégrer explicitement la configuration Capacitor. Nouvelle compilation Android nécessaire pour ses seules images ; aucune n’a été lancée.
- **Badge :** réglage officiel déjà appliqué, sans nouvelle compilation ; fermer/réouvrir l’app si une page ancienne est encore affichée.
- Aucun tarif, donnée, compte, foyer, justificatif, garantie, règle d’accès, clé, certificat, profil, Bundle ID ou workflow de compilation modifié par cette intervention.
- Point de retour global avant ce lot : **`ba07b3d`** ; intermédiaires enregistrés : **`5da61cb`** (espaces iOS), **`dda03a8`** (icônes). Le commit de finition est indiqué dans le message de livraison ; le réglage du badge est externe à Git et se rétablit séparément si nécessaire.