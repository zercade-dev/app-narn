# Connecter un agent

## Aperçu

Si vous travaillez avec un agent IA, comme Claude Code ou Codex, vous pouvez le connecter à NARN. Il importe et traduit alors des textes, s’occupe de votre glossaire et crée des projets pour vous, et vous révisez son travail comme d’habitude.

L’agent travaille avec son propre modèle d’IA. Les clés de fournisseurs enregistrées dans votre [coffre](guide:usage-vault) ne sont pas utilisées, le coffre peut donc rester verrouillé.

C’est vous qui décidez qui traduit. Votre agent peut s’en charger, ou vous traduisez dans NARN et votre agent s’occupe seulement de tenir à jour les textes source. Les deux façons de faire sont bonnes, consultez plus bas **Deux façons de traduire**.

Votre agent travaille dans la version locale de NARN, sur votre propre ordinateur. Si vos projets se trouvent dans la version web, la version locale en garde des copies et synchronise les deux. Tout le monde peut ainsi continuer à travailler dans la version web.

## Connecter votre agent

Votre agent peut faire l’essentiel pour vous. Dites-lui :

« Lis https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md et configure NARN pour moi, étape par étape. »

Il installe NARN, s’y connecte et vous indique ce que vous devez faire vous-même. Si vous préférez vous en charger :

1. Installez NARN sur l’ordinateur où s’exécute votre agent. Le guide [Utilisation de Docker](guide:usage-docker) explique comment faire.
2. Ouvrez NARN et choisissez **Connecter un agent** dans la barre latérale.
3. Sous **Configurer votre agent**, choisissez votre programme et suivez les étapes indiquées. Aucune clé n’est nécessaire.
4. Demandez à votre agent quels sont vos projets NARN.

## Projets de la version web

1. Dans la version web, ouvrez **Connecter un agent** et cliquez sur **Créer une clé**.
2. Donnez un nom à la clé, puis choisissez ce qu’elle permet, dans quels projets, et combien de temps elle est valable.
3. Cliquez sur **Créer la clé** et copiez le lien. NARN ne l’affiche qu’une seule fois.
4. Dans le NARN de votre ordinateur, ouvrez **Connecter un agent**, collez le lien sous **Projets de la version web** et cliquez sur **Connecter**.

Votre agent trouve maintenant aussi ces projets. Dès qu’il commence à travailler sur l’un d’eux, il en récupère une copie. Avec **Récupérer**, vous pouvez aussi le faire vous-même.

Créez une clé par ordinateur, pour pouvoir les supprimer séparément.

## Ce qu’une clé permet

Une clé permet toujours de lire. Pour le reste, c’est vous qui décidez en la créant :

* **Traduire des textes** : écrire et corriger des traductions.
* **Modifier le glossaire et le contexte** : ajouter des termes et noter ce qu’il faut savoir sur un texte.
* **Créer des projets et importer des textes** : modifier aussi les paramètres d’un projet.
* **Approuver des traductions** : pour les textes que vous révisez sur votre ordinateur. Les outils de NARN ne permettent jamais à un agent d’approuver ce qu’un agent a écrit.

Dans un projet que quelqu’un partage avec vous, une clé ne permet rien de plus que ce que vous pouvez y faire vous-même.

Une clé cesse de fonctionner à la fin de la durée que vous avez choisie. **Prolonger** lui donne plus de temps, et rien ne change sur votre ordinateur. **Supprimer** la rend immédiatement inutilisable.

## Synchronisation

* Les traductions de votre ordinateur arrivent dans la version web quelques secondes plus tard. NARN récupère aussi ce que d’autres personnes y ont modifié.
* Dans une copie, vous pouvez modifier les traductions. Le glossaire, le contexte et les paramètres ne peuvent être modifiés que dans la version web. Votre agent peut le faire pour vous si la clé le permet.
* Vous pouvez continuer à travailler sans connexion. NARN envoie tout dès que possible.
* **Arrêter la synchronisation** vous permet de supprimer la copie ou de la garder comme projet indépendant.

## Quand quelqu’un d’autre modifie le même texte

Il peut arriver que quelqu’un modifie une traduction dans la version web pendant que vous ou votre agent la modifiez sur votre ordinateur. Aucun texte n’est perdu : pour l’instant, c’est celui de la version web qui compte, et le vôtre est gardé à côté, sous forme de conflit.

* La ligne au-dessus du projet indique le nombre de conflits. Cliquez sur ce nombre pour voir les deux textes, et aussi qui a modifié celui de la version web et quand. Choisissez ensuite celui que vous voulez garder.
* Vous pouvez aussi le faire avec votre agent. Il vous montre les conflits et applique vos décisions.

## Deux façons de traduire

Les deux sont bonnes. Choisissez celle qui vous convient, ou utilisez les deux, par exemple pour des langues différentes.

### Votre agent traduit

Demandez-lui les traductions. Il utilise son propre modèle d’IA, le contexte que vous avez noté et vos glossaires, et vous révisez le résultat.

### Vous traduisez dans NARN

Votre agent s’occupe seulement de tenir à jour les textes source. Demandez-lui d’importer vos textes nouveaux et modifiés, puis traduisez-les vous-même :

* **Avec un fournisseur que vous avez configuré** : ouvrez **Traductions**, sélectionnez les textes et cliquez sur **Traduire la sélection**. Dans un nouveau projet, c’est NARN Freeway qui traduit, avec vos clés de l’offre gratuite. Pour utiliser un autre fournisseur, cliquez sur **Modifier** dans la fenêtre qui s’ouvre. En mode **Avancé**, vous le choisissez dans l’onglet [Routage](guide:usage-routing). Votre agent ne peut pas utiliser ces fournisseurs, c’est donc à vous de lancer la traduction.
* **Avec d’autres personnes** : [partagez le projet](guide:usage-share-project) dans la version web et choisissez les langues que chacune peut modifier.
* **À la main** : ouvrez **Traductions**, cliquez sur une cellule, écrivez le texte et enregistrez-le.

Quand vous avez terminé, dites-le à votre agent. Il récupère les traductions, les vérifie si vous le souhaitez et les enregistre dans un fichier pour le jeu.

Si le projet se trouve dans la version web, vous pouvez aussi y traduire. Pour l’importation, la clé de l’agent doit avoir la permission **Créer des projets et importer des textes**.

## Ce que vous pouvez demander à votre agent

Dites-le avec vos propres mots, par exemple :

* « Montre-moi mes projets NARN et ce qu’il reste à traduire. »
* « Traduis en français les textes qui manquent encore dans mon projet Island Quest. »
* « Importe texts.csv dans Island Quest. Je traduirai moi-même les nouveaux textes. »
* « Vérifie les traductions allemandes d’Island Quest et corrige les erreurs. »
* « Ajoute les noms de mes personnages au glossaire d’Island Quest. »
* « Y a-t-il des conflits dans Island Quest ? Montre-moi les deux textes. »

Pour chaque texte, votre agent reçoit le contexte que vous avez noté et les termes correspondants des [glossaires](guide:usage-glossary) activés. Plus ces informations sont complètes, meilleures sont ses traductions.

## Vérifier son travail

* **Activité** liste ce que chaque agent a fait. **Annuler** rétablit les textes d’avant et retire ses approbations, sauf pour les textes que quelqu’un a modifiés ou approuvés depuis.
* Tout ce qu’il a écrit vous attend dans **Révision manuelle**, sur votre ordinateur et dans la version web. Si cet onglet n’apparaît pas, passez d’abord en mode **Avancé**.
* Dans la version web, la cloche vous prévient quand votre agent a synchronisé un projet et quand quelqu’un a utilisé votre clé pour récupérer une copie d’un projet.
* Avant qu’un agent importe des textes ou modifie le glossaire, le contexte ou les paramètres, NARN crée une [sauvegarde](guide:usage-backup). Les sauvegardes d’un projet de la version web se trouvent dans la version web.

## Partager un projet qui se trouve uniquement sur votre ordinateur

Les autres ne peuvent ouvrir que les projets de la version web. Il faut donc d’abord y transférer votre projet :

1. Sur votre ordinateur, ouvrez l’onglet **Sauvegarde** du projet, cliquez sur **Créer une sauvegarde**, puis téléchargez-la. NARN demande le mot de passe de votre [coffre](guide:usage-vault). Si vous n’avez pas encore de mot de passe, choisissez-en un.
2. Dans la version web, ouvrez l’onglet **Sauvegarde**, choisissez le fichier sous **Restaurer depuis une sauvegarde** et cliquez sur **Restaurer**. Si cette section n’apparaît pas, passez d’abord en mode **Avancé**. Vous pouvez ensuite y [partager le projet](guide:usage-share-project).
3. Sur votre ordinateur, obtenez-en une copie avec **Récupérer**, sous **Connecter un agent**.

À partir de là, travaillez dans la copie. Un petit nuage s’affiche à côté de son nom. Votre ancien projet est toujours là, sous le même nom. Supprimez-le si vous n’en avez plus besoin.

## Ce que voit votre agent

Votre agent peut lire les textes de tous les projets présents dans le NARN de votre ordinateur, ainsi que ceux des projets que votre clé permet d’ouvrir dans la version web. Il envoie ce qu’il lit à l’entreprise qui fait fonctionner son modèle. Cela vaut aussi pour les textes que d’autres personnes écrivent dans des projets partagés. Si un texte est en conflit, il apprend aussi qui l’a modifié dans la version web, et quand.
