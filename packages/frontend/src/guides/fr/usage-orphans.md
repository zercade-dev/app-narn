# Onglet Orphelins

## Aperçu

L’onglet **Orphelins** sert à examiner les entrées qui ont disparu de votre dernier import. Elles apparaissent généralement après un réimport où une ligne a été supprimée ou a vu son texte source changer : le texte modifié arrive comme une nouvelle entrée, et l’ancienne attend ici avec ses traductions, pour que vous ne perdiez pas votre travail.

Chaque orphelin est apparié à l’entrée qui l’a probablement remplacé, et la file de gauche regroupe les orphelins selon ce qui a changé :

* **Nombres uniquement** : seuls des nombres ont changé, et la ligne affiche la modification, par exemple **25 → 30**. Les textes qui ne diffèrent que par la ponctuation, les espaces ou les majuscules figurent aussi ici.
* **Texte modifié** : la formulation a changé. L’orphelin est apparié à l’entrée la plus proche, et la ligne indique son degré de similarité.
* **Aucune correspondance** : aucune entrée n’est assez proche.
* **Appariement en attente** : n’apparaît que si certains orphelins n’ont pas pu être appariés, parce qu’ils étaient trop nombreux pour un seul passage ou que la similarité de texte n’est pas disponible sur cette base de données. Choisissez leur entrée à la main, ou revenez une fois les autres traités.

Le texte de script client est d’abord apparié par son Text Mapping ID, et ces lignes portent le badge **même clé**.

L’import lui-même ne change rien ici : chaque appariement et chaque traduction proposée attendent que vous les acceptiez.

## Ce que vous pouvez faire

Sélectionnez un orphelin pour voir son appariement : la modification du texte source, l’entrée cible (**changer** permet d’en choisir une autre) et une ligne par langue. Chaque ligne montre le texte qu’aura la langue après acceptation, marqué par rapport à la traduction de l’orphelin comme la modification du texte source. La couleur du badge de langue indique ce que deviendra la traduction ; survolez le badge pour le lire, avec la raison s’il y en a une :

* **ajustée** (vert) : le nouveau nombre est écrit dans la traduction existante, dans le format que cette traduction utilise déjà.
* **demande l’IA** (bleu) : la traduction demande l’IA, parce que la formulation a changé ou qu’un simple remplacement de nombre pourrait être faux, par exemple parce que le nombre est écrit en toutes lettres ou que le nouveau nombre demande une autre forme du pluriel. **Générer avec l’IA** en rédige un brouillon ; sans brouillon, accepter transfère l’ancienne traduction et la marque à réviser. Pendant la création d’un brouillon, la ligne affiche un indicateur de chargement, et en cas d’échec l’icône d’information dit pourquoi.
* **brouillon IA** (bleu) : l’IA a rédigé la traduction mise à jour, marquée par rapport à l’ancienne comme les autres lignes. Survolez le badge pour voir quel module et quel modèle l’ont écrite. Accepter l’enregistre comme traduction IA et, sauf si **Envoyer les brouillons IA acceptés en révision manuelle** est désactivé, l’envoie en **Révision manuelle** ; un brouillon qui a réécrit bien plus que ne l’exigeait la modification de la source porte un avertissement et y va même lorsque ce réglage est désactivé. Modifiez-le avec le crayon et il est enregistré comme votre traduction manuelle. Une ligne cochée affiche son brouillon quelle que soit sa couleur ; le bouton flèche à côté du crayon met le brouillon de côté et revient à la proposition de la ligne.
* **transférée** (gris) : la traduction passe telle quelle.
* **conservée de l’import** (contour) : l’entrée cible a déjà sa propre traduction, différente, et celle-ci reste. Survolez le texte pour voir qu’il vient de l’import. Le bouton horloge à côté du crayon fait passer la ligne à la traduction de l’orphelin, mise à jour avec les nouveaux nombres comme les autres lignes, ou laissée à un brouillon IA quand cela pourrait être faux.
* **à réviser** (ambre) : l’IA ne peut pas intervenir pour cette langue (aucun module IA n’est activé, ou l’entrée est marquée comme ne nécessitant pas de traduction), donc la traduction de l’orphelin est transférée et marquée à réviser. Quand seule la forme du pluriel est en doute, le nouveau nombre est déjà écrit et il ne reste qu’à corriger les mots autour. L’icône d’information à côté du badge indique pourquoi une ligne est à vérifier.
* **déjà à jour dans l’import** (contour) : l’entrée cible a déjà la traduction mise à jour.
* **modifiée** : vous avez changé le texte vous-même.

Le crayon de chaque ligne permet de changer son texte avant d’accepter, même une traduction conservée de l’import ; `Échap` annule la modification, et votre modification compte comme une traduction manuelle. Le texte ajusté ou transféré garde l’étiquette de son auteur : une traduction manuelle reste manuelle, une traduction IA reste IA, et une traduction révisée reste révisée. Le sélecteur à côté de **Traductions** affiche chaque modification en ligne ou place l’ancienne traduction sur sa propre ligne au-dessus de la nouvelle ; ce navigateur retient votre choix. Si aucun module IA n’est activé, une note au-dessus des traductions le signale, avec un lien vers la **configuration globale**.

* **Accepter** (`Entrée`) applique les propositions et retire l’orphelin. Les catégories, le ton et les autres informations de l’orphelin sont copiés vers l’entrée cible là où elle n’en a pas, et l’ancien texte reste dans l’historique de cette entrée, d’où vous pouvez le restaurer.
* **Générer avec l’IA** (`R`) transforme les lignes en liste à cocher, les lignes qui demandent l’IA étant déjà cochées. Cochez toute autre ligne qui a une ancienne traduction pour que l’IA la refasse aussi, même ajustée ou modifiée, puis appuyez sur **Générer** (`R`) pour rédiger les lignes cochées, ou sur **Annuler** (`Échap`). **Accepter** attend jusque-là. Rien n’est enregistré avant que vous acceptiez, et un brouillon est abandonné quand l’orphelin ou les textes dont il est issu changent.
* **Passer** (`S`) laisse l’orphelin pour plus tard. `J` et `K`, ou les flèches, permettent de parcourir la file.
* **Supprimer l’orphelin** (`Suppr`) supprime définitivement l’orphelin et ses traductions, après confirmation.
* **Accepter tous les changements de nombres** accepte d’un coup tout le groupe « Nombres uniquement ». Son infobulle indique combien de traductions seront ajustées, combien de brouillons IA seront enregistrés et combien de langues seront transférées pour révision.
* **Générer des brouillons IA** rédige les lignes qui demandent l’IA et n’ont pas encore de brouillon, pour tous les orphelins ou seulement ceux cochés.
* **Supprimer les orphelins sans correspondance** supprime le groupe « Aucune correspondance » après confirmation. Les orphelins en attente d’appariement n’en font jamais partie.
* Cochez des orphelins pour utiliser **Supprimer la sélection**, ou **Actualiser** la file. Les boutons de l’en-tête n’affichent que des icônes : survolez-en un pour voir son nom.
* **Options IA** définit le module, le modèle et l’effort de raisonnement des brouillons et des revues IA lancés ici. Le bouton indique le module et le modèle utilisés, et votre choix est conservé pour le projet. Tant que vous n’en choisissez pas, le module d’IA le moins cher est utilisé ; NARN Freeway est proposé quand un modèle gratuit est prêt, et choisit alors un modèle pour chaque exécution. Le bouton en forme d’engrenage regroupe trois réglages : **Revue IA des traductions ajustées** fait revoir par l’IA les traductions ajustées à chaque acceptation, **Le texte de l’orphelin l’emporte par défaut** fait partir chaque ligne conservée de l’import de la traduction de l’orphelin, et **Envoyer les brouillons IA acceptés en révision manuelle** envoie en **Révision manuelle** les brouillons IA que vous acceptez. Il est activé par défaut et conservé par projet dans ce navigateur.

L’IA garde la formulation et le ton de la traduction existante et ne change que ce qu’exige le nouveau texte source. Les brouillons s’exécutent en arrière-plan, apparaissent dans l’onglet **Activité** et s’affichent dans leurs lignes une fois prêts. Ils sont enregistrés avec l’orphelin, survivent donc à un rechargement, et rien n’atteint l’entrée avant que vous acceptiez. **Arrêter les brouillons** met fin aux brouillons de l’orphelin affiché et des orphelins générés avec lui (le bouton indique alors combien), et remet leurs lignes comme avant ; quand des brouillons échouent, un message indique pourquoi.

## Flux de travail

1. Réimportez votre CSV source depuis l’onglet **Données**. Le résultat de l’import indique combien d’entrées sont devenues orphelines, avec une courte répartition, et **Examiner les orphelins** ouvre cet onglet. Tant que des orphelins attendent, l’onglet Orphelins en affiche le nombre dans la barre latérale.
2. Commencez par **Nombres uniquement** : vérifiez un ou deux appariements, puis utilisez **Accepter tous les changements de nombres**.
3. Parcourez **Texte modifié** : vérifiez que chaque orphelin est apparié à la bonne entrée, utilisez **changer** sinon, puis **Générer avec l’IA**, vérifiez les brouillons et **Accepter**.
4. Dans **Aucune correspondance**, choisissez une entrée avec **changer** quand le texte existe encore sous une autre forme, et supprimez le reste avec **Supprimer les orphelins sans correspondance**.
5. Vérifiez les brouillons IA acceptés et les traductions transférées marquées à réviser, dans **Révision manuelle**, sous **Des orphelins**.

Quand la file est vide, chaque entrée importée correspond au projet actuel — rien n’est orphelin.
