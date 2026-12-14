# Vérifier le candidat de connexion et les abonnements

Cette branche prépare la connexion au projet Supabase de Paris depuis le site et le build iOS 1.0 (8). Elle ne lance aucun déploiement. Elle conserve le schéma Drizzle de référence 0000 à 0031. Le schéma d'essai avec corbeille reste indépendant.

## Essai sans compte réel

Lancer les commandes à la racine dans un environnement isolé avec Node 24, Bun 1.3.5 et une copie de travail propre. Le serveur local reçoit des valeurs fictives, simule les services distants et utilise une paire de clés éphémère. Le test ne crée aucun achat.

```sh
bun install --frozen-lockfile --ignore-scripts
npm test -- --maxWorkers=3
node_modules/.bin/tsc --noEmit
VITE_SUPABASE_URL=https://cohfcprkwiszcenxzalg.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fictif \
VITE_MG_PARIS_AUTH=true VITE_ENABLE_APPLE_PURCHASES=false \
VITE_ENABLE_GOOGLE_PLAY_PURCHASES=false npm run build
work=$(mktemp -d)
npm install --prefix "$work" --ignore-scripts --no-fund --no-audit --save-exact miniflare@5.20261208.1
cp tools/validation-paris/worker.mjs "$work/worker.mjs"
node "$work/worker.mjs" .output/server
```

Le test couvre les deux origines HTTPS autorisées, les trois noms de fournisseur, le refus d'un retour sans témoin de session, la page de connexion, les six références Apple, l'indisponibilité du service, une identité divergente et l'isolation du Sandbox. Les contrôles de la base réelle de test restent distincts de cette simulation. Les paramètres du simulateur incluent la compatibilité `fetch_redirect_error`.

## Conditions avant essai sur appareil

### Restauration Apple sans nouvelle vente

Pour la recette de restauration uniquement, utiliser `VITE_ENABLE_APPLE_RESTORE=true` avec `VITE_ENABLE_APPLE_PURCHASES=false` et `APPLE_STORE_PURCHASES_ENABLED=false`. Laisser les autres stores désactivés. Le client iOS affiche « Restaurer mes achats » sur Tarifs sans charger les offres ni lancer de vérification avant le geste de l’utilisateur. Le réglage de restauration est désactivé par défaut. Une version avec achats Apple activés conserve le bouton de restauration.

Vérifier le compte propriétaire du foyer et la configuration serveur avant cet essai. Utiliser uniquement le Sandbox et la préproduction dédiée pour un reçu de test. Le projet de Paris n’est pas le serveur Sandbox et ne doit recevoir aucun reçu de démonstration. La restauration peut actualiser le droit du foyer si le serveur confirme une transaction. Vérifier également l’absence de nouvel achat et de réservation. Une simulation locale ne vaut pas un test sur iPhone.

### Connexions

Sur la base de test de Paris, la création de comptes et le fournisseur Google sont désactivés. L'écran masque ces choix par défaut. Pour les proposer ultérieurement, vérifier chaque réglage côté serveur et son parcours complet avant d'activer respectivement `VITE_MG_PARIS_SIGNUPS` et `VITE_MG_PARIS_GOOGLE` à `true` lors de la compilation. Le masquage côté interface ne remplace pas les autorisations du serveur.

Après une interruption de la connexion Lovable sur iOS, le bouton « Choisir mon compte Lovable » ouvre uniquement la page d'accueil de Lovable dans le navigateur iOS. Le retour ne déclenche aucune connexion automatique. Vérifier le choix du compte puis relancer explicitement la connexion. La version installée doit être testée sur appareil après configuration des retours.

- Garder le client et le serveur sur la même base. Le client exige la clé publique du projet et `VITE_MG_PARIS_AUTH=true`. Le serveur contrôle `SUPABASE_URL` et `MG_PARIS_AUTH=true`. Le serveur destinataire doit prendre en charge le chemin exact `/~oauth/initiate` avant tout autre gestionnaire. Éviter la réécriture automatique entre les deux noms de domaine.
- Pour chaque origine du site, `https://mesgaranties.com` et `https://www.mesgaranties.com`, vérifier les adresses exactes de retour Supabase `/api/ios/return` pour iOS et `/auth` pour le navigateur. Conserver les liens de récupération existants. Éviter les motifs génériques. Ne pas journaliser les paramètres, les en-têtes privés ou les réponses de connexion.
- Le build iOS impose le chemin de départ, trois paramètres et une valeur hexadécimale de 64 caractères. Le client transforme le défi public S256 en hexadécimal. Le serveur reconstruit le défi et fait revenir le navigateur système sur le même hôte. Le retour transporte un code à usage unique et un état. Seul le client à l'origine de la connexion détient le vérificateur. Contrôler cette chaîne sur un appareil avant toute bascule.
- Le bouton de reprise Lovable est limité à la connexion. Vérifier le réglage de création des comptes du fournisseur, le choix du bon compte et la conservation des identités multiples. Une simulation Google ne prouve pas l'activation du fournisseur. Sur Android natif, ce candidat Paris conserve uniquement la connexion par adresse électronique tant que le retour Android ne fonctionne pas sur appareil. La démo existante utilise sa configuration distincte.
- Pendant la recette, laisser les achats désactivés dans le client et sur le serveur. Conserver les tests de paiement Apple et Google sur la préproduction dédiée. Vérifier séparément les droits sur les fichiers, la restauration, les notifications, les textes commerciaux et le dossier de soumission. Aucune opération sur le domaine ou les données en service ne fait partie de cet essai.
