# Corbeille — interface candidate, non activée

Le composant DocumentTrashPanel permet de consulter séparément les objets et justificatifs en corbeille, de confirmer une restauration et de recharger les résultats. Il indique les lectures incomplètes, les échecs de connexion ou les changements de droits sans afficher une fausse corbeille vide. Il ne permet aucune suppression définitive.

Les tests utilisent exclusivement un adaptateur fictif. Le composant n'est importé par aucune route ni interface de production. Il ne modifie ni les données ni les migrations. Un changement de session/périmètre doit remonter une nouvelle clé de session et l'adaptateur doit annuler ou ignorer les résultats obsolètes.

Avant activation : concevoir l'adaptateur authentifié pour les tables et droits réels, vérifier le timestamp attendu et la restauration dans une transaction côté serveur, contrôler la portée du foyer à chaque opération, ajouter la pagination côté serveur, tester sur une copie de données et sur iPhone. Les règles de conservation, la suppression définitive et la reprise historique sont des chantiers séparés. Une restauration d'objet ne doit jamais provoquer de suppression physique de justificatif.

Le laboratoire de stockage précédent (run 49152640665) a réussi 96 contrôles sur des PDF fictifs. Cela ne constitue pas un transfert réel de stockage.
