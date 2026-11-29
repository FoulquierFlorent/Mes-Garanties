# Roadmap

## Retour OAuth iOS — TestFlight build 2
- [x] Remplacer sur iOS le navigateur sans transmission de session par une session d’authentification système avec retour validé
- [x] Tester session, annulations, erreurs et absence de changement Android/web (tests et retour système simulé avec session réelle)
- [x] Indiquer les étapes de publication et recompilation manuelles et les limites des essais physiques
- [ ] Confirmer le parcours complet sur iPhone (nécessite publication et nouveau TestFlight, non déclenchés)

## Déconnexion accessible
- [x] Ajouter Mon compte en bas de Foyer, avec confirmation et déconnexion commune au bouton existant
- [x] Vérifier annulation, fermeture de session et retour à la connexion sans suppression des données (11 tests ; parcours réel sur téléphone au navigateur)

## Zones de sécurité iOS
- [x] Corriger les espaces natifs de l’en-tête, du contenu et des fenêtres sans changer Android ou le web
- [x] Vérifier les pages publiques et connectées, les menus et fenêtres sur plusieurs formats (simulation, sans test physique)
- [x] Fournir le bilan et les limites des vérifications, sans compilation ni publication native

## Document complémentaire — deuxième phase TestFlight
- [x] Masquer le badge client via le réglage officiel et auditer la connexion Lovable sans retirer d’accès
- [x] Vérifier la connexion Apple et la règle 4.8 ; préparer les étapes manuelles si la configuration manque
- [x] Remplacer les icônes Lovable iOS, Android et web et les écrans de démarrage avec le logo officiel
- [x] Auditer les fonctions natives, la conformité Apple et prioriser les fonctions nouvelles sans les développer
- [x] Fournir un bilan unique : modifications, tests, limites, interventions manuelles, recompilation et point de retour
- [x] Ajouter le bouton Apple officiel à la connexion et prendre en charge le fournisseur dans le parcours OAuth partagé (163 tests ; demande OAuth vérifiée au navigateur)
- [x] Implémenter le retour sécurisé iOS vers l’app native (essai physique en attente du prochain TestFlight)
- [ ] Terminer la révocation Apple lors de la suppression du compte (hors du correctif de connexion)
- [ ] Retirer la connexion Lovable après ajout d’un autre accès au compte qui en dépend exclusivement (validation du titulaire nécessaire)
- [ ] Vérifier sur iPhone réel le clavier, les autorisations, OAuth, les fichiers et la reprise de session (prochain TestFlight, non lancé)

- [x] Ajouter « Envoyer un e-mail de test » dans Foyer, réservé à l’adresse vérifiée du compte
- [x] Afficher le chargement puis une confirmation ou une erreur après l’envoi du test
- [x] Envoyer et vérifier un message d’exemple depuis Foyer sur téléphone (envoi confirmé ; réception en boîte à confirmer par Florent)

- [x] Rétablir l’aperçu et vérifier les pages et interactions sur téléphone après connexion

- [x] Bandeaux d'accroche : style moins formel, plus bandeau d'information, phrases moins slogans
- [x] Enregistrer mesgaranties.com comme domaine d’envoi et préparer l’infrastructure d’e-mails
- [x] Terminer la vérification DNS de mesgaranties.com
- [x] Préparer le modèle et l’envoi automatique des alertes d’expiration de garantie
- [x] Permettre à chaque membre du foyer de choisir son délai d’alerte e-mail
- [x] Vérifier les alertes sur téléphone : délai enregistré, conservé après rechargement puis réglage initial restauré
- [ ] Vérifier l’envoi réel des alertes (version publiée à mettre à jour et réception réelle à confirmer)
- [x] Préparer Mentions légales, Confidentialité et CGU avec champs « À compléter », sans données fictives
- [x] Alléger la fiche objet : essentiel visible, justificatifs et démarches en rubriques dépliables
- [x] Simplifier l'ajout d'un objet : ticket, nom, date d'abord, détails facultatifs repliables
- [x] Vérifier à l'écran sur téléphone que le n° et la date de facture/commande sont bien sous la date d'achat
- [x] Tester le scan d'un ticket/facture : le n° et la date de facture doivent se remplir seuls
- [x] Nouvelle maquette Tarifs : bascule mensuel/annuel, Solo, Famille, section professionnels Titane
- [x] Vérifier à l'écran sur téléphone la nouvelle page Tarifs (bascule, cartes, section pro)
- [x] Dossier assurance : choix de période (tout / année / dates libres) avant génération
- [x] Dossier assurance : section « biens sans justificatif » avec valeur déclarée et infos disponibles
- [x] Dossier assurance : nom de fichier PDF avec le nom de l'offre et la période choisie
- [x] Abonnements : offre du foyer (Gratuit / Solo / Famille / Titane) modifiable sur la page Foyer ; export du dossier assurance réservé à Solo et Famille
- [x] Tester à l'écran avec Gratuit : le 5e objet s'ajoute, le 6e est bloqué
- [x] Titane : téléchargement ZIP des justificatifs et export CSV pour l'expert-comptable
- [x] Famille : invitations par e-mail et attribution des objets aux membres
- [x] Inclure Titane dans l'accès au dossier d'assurance
- [x] Famille : renvoyer ou révoquer une invitation, retirer un membre avec confirmation et récapitulatif des accès supprimés
- [x] Contrôler que le ZIP contient les justificatifs attendus et que le CSV s'ouvre dans un tableur
- [x] Tester l'accès assurance Titane, son blocage Gratuit (écran, URL directe, requête API) et les changements d'offre

- [x] Pages légales (mentions, confidentialité, CGU) avec champs à compléter
- [x] Objets : tri par échéance + filtres rapides
- [x] Accueil : indicateur de valeur couverte
- [x] Valeur protégée : garanties actives seulement + état sans montant
- [x] Tests filtres rapides / tri (y compris aucun résultat)

- [x] Créer une fiche d’achat depuis une photo de ticket, avec vérification et correction avant enregistrement
- [x] Suppression définitive du compte avec confirmation et explication (données personnelles, objets partagés)
- [x] Signature de marque sous le logo de l'accueil

## Amélioration progressive du document
- [x] Phases 1 à 3 : ajout simplifié, garanties supplémentaires et modes de rappels
- [x] Phase 4 : fiche compacte, garanties détaillées modifiables et contrats consultables
- [x] Vérifier la fiche sur téléphone, la sauvegarde et le rechargement

- [x] Finitions des fiches : durée visible, aperçu de fin, annulation et boutons mobiles
- [x] Vérifier une modification réelle, son rechargement et restaurer les valeurs initiales sur téléphone (320, 375 et 390 px ; 123 tests réussis)
- [x] Rétablir le repère rouge de la garantie légale de conformité dans l’ajout d’un objet
- [x] Réafficher les cinq garanties supplémentaires les unes sous les autres avec leurs couleurs et vérifier leur saisie sur téléphone
- [x] Carnet d’entretien étape 1 (page, ajout, suggestions, totaux)
- [x] Carnet d’entretien étape 2 (entretiens au calendrier, fréquence personnalisée en mois, suppression)
- [ ] Carnet étapes 3 à 4 (garanties de réparation, coût réel et frise sur la fiche, export PDF et lien SAV)
- [x] Tester la saisie et l’enregistrement des cinq garanties supplémentaires : ajout, modification et conservation après rechargement vérifiés, aucun défaut trouvé
- [x] Vérifier les garanties et leurs couleurs lors de la modification d’un objet existant : valeurs et six codes couleur corrects après rechargement

## Lot prioritaire du document « Amélioration du système de garanties » (limite de 3,6 crédits)
- [x] Enrichir les types de vendeur et l’état du produit sans modifier les objets existants
- [x] Fiabiliser les règles légales : neuf, occasion, reconditionné, particulier, cadeau et origine inconnue
- [x] Ajouter les informations simples, la garantie des vices cachés sans fausse échéance et les sources officielles
- [x] Tester les calculs et le parcours d’ajout sur téléphone (140 tests réussis, ajout réel avec justificatif et rechargement vérifiés)
- [x] Historique Réparations et SAV sur la fiche objet (prolongation légale de 6 mois, remplacement à 24 mois)
- [x] Ajouter une intervention sur un objet de test, vérifier les calculs de garantie à l’écran et corriger les défauts trouvés (10/07/2027 partout, 145 tests réussis, objet supprimé)
- [x] Ajouter sur la fiche objet le suivi d’une assurance casse ou vol : numéro de contrat et dates de couverture (enregistrement et rechargement vérifiés, 147 tests réussis)
- [ ] Hors de ce lot limité : durées commerciales en mois ou années (à reprendre avec un nouveau budget)
