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
* **passe IA** (bleu) : l’IA met la traduction à jour quand vous acceptez. C’est le cas quand la formulation a changé, et quand un simple remplacement de nombre pourrait être faux, par exemple parce que le nombre est écrit en toutes lettres ou que le nouveau nombre demande une autre forme du pluriel.
* **transférée** (gris) : la traduction passe telle quelle.
* **conservée de l’import** (contour) : l’entrée cible a déjà sa propre traduction, différente, et celle-ci reste. Survolez le texte pour voir qu’il vient de l’import. Le bouton horloge à côté du crayon fait passer la ligne à la traduction de l’orphelin, mise à jour avec les nouveaux nombres comme les autres lignes, ou envoyée à l’IA quand cela pourrait être faux.
* **à réviser** (ambre) : l’IA ne peut pas intervenir pour cette langue (aucun module IA n’est activé, ou l’entrée est marquée comme ne nécessitant pas de traduction), donc la traduction de l’orphelin est transférée et marquée à réviser. Quand seule la forme du pluriel est en doute, le nouveau nombre est déjà écrit et il ne reste qu’à corriger les mots autour. L’icône d’information à côté du badge indique pourquoi une ligne est à vérifier.
* **déjà à jour dans l’import** (contour) : l’entrée cible a déjà la traduction mise à jour.
* **modifiée** : vous avez changé le texte vous-même.

Le crayon de chaque ligne permet de changer son texte avant d’accepter, même une traduction conservée de l’import ; `Échap` annule la modification, et votre modification compte comme une traduction manuelle. Le texte ajusté ou transféré garde l’étiquette de son auteur : une traduction manuelle reste manuelle, une traduction IA reste IA, et une traduction révisée reste révisée. Le sélecteur à côté de **Traductions** affiche chaque modification en ligne ou place l’ancienne traduction sur sa propre ligne au-dessus de la nouvelle ; ce navigateur retient votre choix. Si aucun module IA n’est activé, une note au-dessus des traductions le signale, avec un lien vers la **configuration globale**.

* **Accepter** (`Entrée`) applique les propositions et retire l’orphelin. Les catégories, le ton et les autres informations de l’orphelin sont copiés vers l’entrée cible là où elle n’en a pas, et l’ancien texte reste dans l’historique de cette entrée, d’où vous pouvez le restaurer.
* **Tout retraduire avec l’IA** (`R`) envoie plutôt toutes les langues à l’IA.
* **Passer** (`S`) laisse l’orphelin pour plus tard. `J` et `K`, ou les flèches, permettent de parcourir la file.
* **Supprimer l’orphelin** (`Suppr`) supprime définitivement l’orphelin et ses traductions, après confirmation.
* **Accepter tous les changements de nombres** accepte d’un coup tout le groupe « Nombres uniquement ». Son infobulle indique combien de traductions seront ajustées et combien partent à l’IA.
* **Supprimer les orphelins sans correspondance** supprime le groupe « Aucune correspondance » après confirmation. Les orphelins en attente d’appariement n’en font jamais partie.
* Cochez des orphelins pour utiliser **Supprimer la sélection**, ou **Actualiser** la file. Les boutons de l’en-tête n’affichent que des icônes : survolez-en un pour voir son nom.
* **Options IA** définit le module, le modèle et l’effort de raisonnement de chaque passe IA lancée ici. Le bouton en forme d’engrenage regroupe deux réglages : **Revue IA des traductions ajustées** fait revoir par l’IA les traductions ajustées à chaque acceptation, et **Le texte de l’orphelin l’emporte par défaut** fait partir chaque ligne conservée de l’import de la traduction de l’orphelin.

L’IA garde la formulation et le ton de la traduction existante et ne change que ce qu’exige le nouveau texte source. La passe IA s’exécute en arrière-plan et apparaît dans l’onglet **Activité**. Ses résultats sont marqués à réviser, et un résultat qui a réécrit bien plus que nécessaire porte en plus un avertissement.

## Flux de travail

1. Réimportez votre CSV source depuis l’onglet **Données**. Le résultat de l’import indique combien d’entrées sont devenues orphelines, avec une courte répartition, et **Examiner les orphelins** ouvre cet onglet. Tant que des orphelins attendent, l’onglet Orphelins en affiche le nombre dans la barre latérale.
2. Commencez par **Nombres uniquement** : vérifiez un ou deux appariements, puis utilisez **Accepter tous les changements de nombres**.
3. Parcourez **Texte modifié** : vérifiez que chaque orphelin est apparié à la bonne entrée, utilisez **changer** sinon, puis **Accepter**.
4. Dans **Aucune correspondance**, choisissez une entrée avec **changer** quand le texte existe encore sous une autre forme, et supprimez le reste avec **Supprimer les orphelins sans correspondance**.
5. Une fois la passe IA terminée, filtrez l’onglet **Traductions** sur **À réviser** pour vérifier ce qu’elle a changé.

Quand la file est vide, chaque entrée importée correspond au projet actuel — rien n’est orphelin.
