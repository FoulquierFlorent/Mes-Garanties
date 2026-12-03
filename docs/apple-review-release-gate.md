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