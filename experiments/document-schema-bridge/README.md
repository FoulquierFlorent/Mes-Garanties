# Passerelle vers le schéma applicatif existant — candidat local

Cette répétition utilise les 32 migrations Drizzle 0000–0031 du dépôt, sur un nouveau Supabase local jetable. Elle ne modifie pas le journal, ne crée aucune migration Drizzle, ne consulte aucune donnée distante et ne déploie rien. Le schéma de préproduction actuel n'est pas affirmé identique : le lot de sortie 0025–0031 doit être confirmé séparément.

## Ce qui est différent du laboratoire précédent

Les nouvelles associations utilisent directement public.items (user_id et household_id), et les droits public.household_members et public.households.created_by. Aucune duplication des objets ni des memberships. Le schéma actuel n'a pas de rôle admin/reader explicite ; la règle candidate, volontairement prudente et non validée comme règle commerciale, est lecture par les membres actuels et gestion par propriétaire du document/objet ou créateur du foyer encore membre. Elle n'accorde aucun droit à un ancien membre. Les abonnements ne sont pas modifiés.

Le candidat ajoute une clé de périmètre générée à la copie locale de public.items. Les clés étrangères composées protègent une association contre une suppression ou un changement de périmètre depuis un ancien client. Une nouvelle bibliothèque avec security_invoker suit les RLS des véritables tables. Les mutations directes du nouveau stockage sont refusées ; une transaction serveur vérifie acteur, droits, espace, révision, timestamp et écrit un événement de corbeille/restauration. Les bytes des originaux sont lus sous JWT, vérifiés SHA-256 et conservés dans un bucket privé distinct. Le contrat de lecture/téléchargement/corbeille est celui de l'interface candidate. Le service de test ne doit jamais être embarqué dans l'application.

Le scénario copie uniquement une facture fictive approuvée depuis un dossier historique de l'ancien bucket, avec provenance connue par construction. Il ne prétend pas intégrer la reprise transactionnelle complète, les 7 pièces historiques réelles, les OCR ou un inventaire réel.

## Conditions bloquantes avant activation

- Vérifier le schéma effectif de la cible isolée ; garder l'ancien parcours tant que les services et l'autorisation de bascule ne sont pas validés.
- Intégrer le protocole d'upload, la récupération et les autres transitions du laboratoire au modèle réel, sans jamais importer les fixtures dans src.
- Les clés étrangères de protection bloquent intentionnellement les anciennes suppressions/transferts d'objets liés : adapter les fonctions de création/jonction de foyer, les changements d'attribution, la corbeille des objets et l'effacement de compte. Ne pas supprimer les protections pour faire passer une ancienne opération. Un objet sans association nouvelle peut encore être supprimé par un ancien client ; une stratégie de bascule et de gel/reconciliation des écritures existantes reste nécessaire. Les anciennes règles Storage sont inchangées.
- La publication du fichier de test est une fixture de serveur, pas une API de production ou un protocole de réservation idempotent. Aucun transport HTTP ou entrée dans une route de l'application n'est activé.
- Choisir une politique de rôles, de rétention, d'export et d'effacement compatible avec les offres réelles. Préparer l'activation côté serveur refusée par défaut, liée à une version de schéma/permissions vérifiée. Le sujet « analyse et scan etc dans les finances » reste ouvert.
- Les vérifications de migration et de régression sont exécutées sur Ubuntu standard public, jamais sur une base hébergée. Pas de Lovable, runner payant ni IA.

Sources de conception RLS et Storage : https://supabase.com/docs/guides/database/postgres/row-level-security et https://supabase.com/docs/guides/storage/security/access-control .

## Correction de la recette et compatibilité des anciennes opérations

Le run 49190360775 a exécuté les 32 migrations avant d'échouer sur la garde de démarrage du seed candidat. Le test textuel de la politique 0031 dépendait du format produit par PostgreSQL ; il est remplacé par une garde structurelle avec erreurs distinctes. Les contrôles pgTAP et Auth réels restent nécessaires : ce test structurel n'est pas une preuve de sécurité. Le scénario étend la vérification aux RPC historiques de création de foyer, jonction par code et invitation, et au rollback de l'opération entière lorsque la clé étrangère empêche un déplacement privé non confirmé. Aucune modification de ces fonctions existantes.

L'ancienne suppression de compte retire les fichiers avant les lignes objets. Elle peut donc laisser une suppression partielle si le nouveau schéma refuse ensuite la suppression de la fiche. Le scénario utilise le vrai planificateur existant sur des fiches fictives et une nouvelle inspection strictement en lecture seule des incompatibilités connues : objets liés qui seraient supprimés, originaux privés ou partagés attribués, foyers seuls/créés contenant des originaux. Ce diagnostic est réservé au serveur, ne révèle pas les noms ou fichiers, et n'est jamais une autorisation d'effacement, même si les compteurs sont nuls. Aucun compte n'est supprimé et aucun appel au flux d'effacement réel. Avant activation, concevoir la suppression de compte complète et sûre, sans la désactiver dans la version publiée ni perdre les droits à l'effacement. La garde de compatibilité et le diagnostic restent des expériences locales. Recette CI requise.
