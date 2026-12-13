# Mes Garanties — Bibliothèque indépendante et corbeille (conception, non déployée)

Ce document décrit un lot ultérieur, distinct des migrations validées 0025–0031. Il ne contient pas de SQL exécutable et ne change ni les tables existantes ni les règles RLS.

## 1. Premier incrément livré dans la branche d'audit

Bibliothèque de justificatifs en lecture seule : lecture des fiches accessibles par lots de 20, dossiers receipts paginés (500 entrées maximum par dossier, avertissement au plafond), recherche sur les résultats chargés, filtre PDF/image/autre et statut de garantie, téléchargement de l'original avec vérification d'accès avant et après. Les fichiers dérivés OCR ne sont pas présentés comme des originaux. Les dossiers illisibles sont signalés, jamais traités comme preuve d'absence. Cette vue n'est pas encore une base documentaire indépendante et ne récupère pas les documents historiques orphelins.

## 2. Modèle cible (à prototyper sur base locale et données fictives)

- Document : identifiant immuable, nom d'origine, taille, type validé, empreinte SHA-256, état de chargement, emplacement opaque, propriétaire vérifié et périmètre explicite personnel ou foyer. Stockage privé séparé des chemins des objets. Un document peut exister sans être classé.
- Liaison document–objet : plusieurs objets par document et plusieurs documents par objet ; création et retrait contrôlés côté serveur. Un lien n'élargit jamais les droits de lecture du document. Les périmètres doivent être compatibles ; un document privé lié à un objet partagé ne devient pas partagé automatiquement.
- Corbeille : archivage logique et restauration. La suppression d'un objet retire seulement ses liens ; les documents restent dans la bibliothèque. La mise en corbeille d'un document ne touche pas aux objets ; le retrait d'un lien n'efface aucun octet.
- Conservation : proposer un délai de récupération (par exemple 30 jours) à valider avec la politique de confidentialité et les obligations d'effacement. Pas de purge automatique dans le premier prototype. Suppression définitive explicite, autorisée et journalisée ; prévoir les demandes d'effacement sans délai injustifié.
- Rôles foyer : propriétaire/admin, membre autorisé, lecture seule. Pas de droit d'édition ou de suppression déduit de la seule visibilité. Recalculer les autorisations à chaque opération. Le départ d'un membre révoque immédiatement les accès serveur, sans prétendre effacer une copie déjà téléchargée.
- Téléversement en deux étapes : enregistrement d'intention vérifié, upload vers chemin réservé, validation de la taille/empreinte, confirmation côté serveur. Réconciliation des états interrompus, reprise idempotente et verrouillage en concurrence. Aucun fichier n'est effacé sur une simple erreur réseau.
- Dédoublonnage : par empreinte exacte et taille dans un même périmètre autorisé, jamais global entre foyers. Même contenu et noms différents ne signifient pas nécessairement même usage. Demander confirmation avant de fusionner ; conserver les provenances.
- Pas de chemin utilisateur utilisé comme chemin de stockage, pas de bucket public, pas de clé serveur dans le navigateur, pas de métadonnée modifiable par l'utilisateur comme source d'autorisation.

## 3. Reprise des justificatifs historiques

Avant tout transfert : inventaire chiffré, liste des fichiers d'origine et empreintes sur copie protégée. Import idempotent sans suppression de la source ; comparaison des octets et des accès par compte ; nouvelle écriture capturée ou pause explicitement autorisée pendant la bascule. Les 7 cas sans objet reconnu sont conservés dans une quarantaine privée réservée à l'opérateur autorisé jusqu'à preuve du propriétaire et du rattachement. Ni nom similaire ni date/poids suffisent à attribuer un fichier. Ne jamais les exposer dans la bibliothèque d'un foyer sans preuve.

## 4. Recette obligatoire avant choix de migration

- A peut lire son document ; B hors foyer ne peut ni lister, ni télécharger, ni lier, ni restaurer ; tester toutes les routes et le stockage directement sous JWT utilisateurs.
- A ne peut attribuer un document à B, ni le déplacer vers un autre foyer non autorisé ; un lecteur ne peut modifier, purger ni inviter.
- Une facture liée à deux objets survit au retrait d'un lien, à la suppression de l'autre objet et à la restauration ; aucun doublon de fichiers ni fuite entre foyers.
- Upload annulé/interrompu, retry, deux uploads simultanés et purge simultanée : opérations cohérentes et récupérables, preuve de l'absence de perte.
- Sortie du foyer et changement de formule : accès conforme aux droits, documents conservés, export des documents encore autorisés.
- Vérification par hash, taille, identifiants, relations et nombre de fichiers avant et après restauration ; test de montée en charge, quotas, sauvegarde et retour arrière.
- Tester les fonctions d'administration sur copie isolée et les politiques SQL avec pgTAP. Auditer le schéma et les permissions, vérifier la réversibilité et le traitement des écritures récentes. Aucun déploiement, nouveau numéro de migration Drizzle ou import de fichiers réels à ce stade.

## 5. Séparation de la publication

Conserver la branche de sortie et le build 8. Ne pas ajouter la conception à la migration actuellement bloquée. L'implémentation du nouveau modèle, les tests SQL et le transfert des fichiers réels nécessitent un lot séparé et une décision de mise en service explicite.

## Répétition du transfert depuis un stockage historique (laboratoire)

Le run 49171829437 a validé 282 contrôles locaux. Le nouvel incrément ajoute un registre de provenance et d'approbation **fictif**, inaccessible aux utilisateurs et non modifiable par le processus de copie. Une source approuvée réserve un seul identifiant de destination et un token de reprise. Les octets de la source gelée et de la destination sont vérifiés avant publication, sans écrasement ni suppression ; un transfert interrompu reprend la réservation. La publication transactionnelle enregistre une copie indépendante, et son association n'est effectuée que pour la fiche et la révision approuvées, dans le périmètre autorisé. Si la cible est devenue indisponible, la publication indépendante est autorisée seulement parce que l'approbation du manifeste couvre explicitement cette issue. Une reprise ne restaure ni ne rattache automatiquement une cible modifiée. Les cas non approuvés, les empreintes incompatibles et les conflits de destination ne deviennent pas visibles. Le scénario vérifie à la fin les cinq sources fictives et tous les originaux publiés. Aucun accès aux 7 pièces historiques réelles. Le laboratoire ne prouve pas la provenance, ne met pas en place le gel des anciennes écritures en production, ne traite pas encore les photos/OCR historiques, ni les imports réels à grande échelle. Le rapprochement des écritures récentes, les politiques réelles et le retour arrière restent indispensables. Aucune migration Drizzle, aucun transfert réel ni déploiement. Validation CI requise.

## Nouveaux imports et concurrence avec la corbeille

Les recettes 49175792580 (563 tests, TypeScript, build Web) et 49175792594 (315 contrôles) valident l'incrément de copie historique ; le lot A distinct a validé 428 tests avec sa suspension temporaire des suppressions. Le nouveau protocole v2 d'import fictif réserve un identifiant dans le même espace que les anciens imports et les copies historiques, avec un token, le propriétaire issu du JWT, la taille/empreinte calculées par le serveur, le périmètre, la cible et sa révision. Ces valeurs ne peuvent pas être réécrites par le processus de transfert. L'ancien RPC de publication ne peut pas publier une intention v2. Les octets sont téléversés sans écrasement et comparés avant publication. La transaction contrôle les droits courants et la révision de la fiche, et crée l'original, le lien et l'événement journalisé ensemble. Si la cible change, la publication indépendante n'est possible que si le choix a été explicitement autorisé au départ ; sinon la demande reste en attente de revue, avec les octets intacts et invisibles. Aucun rattachement automatique après restauration. Les nouvelles opérations ne sont pas un outil de copie des documents historiques réels.

Limites : prototype PDF uniquement, clé privilégiée confinée à la fixture de serveur de laboratoire ; le client réel, la reprise des demandes en attente (approbation explicite distincte), la gestion des fichiers non-PDF, les dérivés OCR, les politiques et rôles réels, la réconciliation des écritures historiques et la suppression de compte doivent être raccordés avant une activation. Les reçus d'une publication précédente ne prouvent pas que le lien ou le document est encore actif. Pas de purge ni de prise de contrôle d'une réservation incertaine. Aucun changement de schéma hébergé ou des migrations Drizzle. Nouvelle CI requise.
