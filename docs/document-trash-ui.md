# Corbeille — interface candidate, non activée

Le composant DocumentTrashPanel permet de consulter séparément les objets et justificatifs en corbeille, de confirmer une restauration et de recharger les résultats. Il indique les lectures incomplètes, les échecs de connexion ou les changements de droits sans afficher une fausse corbeille vide. Il ne permet aucune suppression définitive.

Les huit tests React validés utilisent un adaptateur fictif. Un adaptateur de laboratoire distinct, jamais chargé par une route, est maintenant testé avec les JWT utilisateurs et le stockage local. Le composant n'est importé par aucune route ni interface de production. Il ne modifie ni les données ni les migrations. Un changement de session/périmètre doit remonter une nouvelle clé de session et l'adaptateur doit annuler ou ignorer les résultats obsolètes.

Avant activation : concevoir l'adaptateur authentifié pour les tables et droits réels, vérifier le timestamp attendu et la restauration dans une transaction côté serveur, contrôler la portée du foyer à chaque opération, ajouter la pagination côté serveur, tester sur une copie de données et sur iPhone. Les règles de conservation, la suppression définitive et la reprise historique sont des chantiers séparés. Une restauration d'objet ne doit jamais provoquer de suppression physique de justificatif.

Le laboratoire de stockage précédent (run 49152640665) a réussi 96 contrôles sur des PDF fictifs. Cela ne constitue pas un transfert réel de stockage.

## Raccordement candidat

`experiments/document-storage-v2/trash-gateway.ts` implémente le contrat de l'interface : lecture paginée par identifiant, résultats incomplets signalés, session fixe vérifiée, restauration conditionnée au timestamp exact et soumise aux RLS. Les tests de laboratoire couvrent les confirmations périmées, la concurrence et le retrait d'un membre. L'adaptateur refuse tout hôte non local et n'utilise pas de clé privilégiée. Les accès actuels du prototype autorisent encore les mises à jour directes de trashed_at par les gestionnaires : une future API de production devra imposer son propre contrat de transition, vérifier la révocation de session, intégrer les droits réels et gérer une pagination cohérente sous modifications concurrentes. Aucune activation ni migration. Validation CI requise.
