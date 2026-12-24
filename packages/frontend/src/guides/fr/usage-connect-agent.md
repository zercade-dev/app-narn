# Connecter un agent

## Aperçu

Si vous travaillez avec un agent IA, comme Claude Code ou Codex, vous pouvez le connecter à NARN. Il traduit alors des textes, s’occupe de votre glossaire et crée des projets pour vous, et vous révisez son travail ici comme d’habitude.

L’agent travaille avec son propre modèle d’IA. Les clés de fournisseurs enregistrées dans votre [coffre](guide:usage-vault) ne sont pas utilisées, le coffre peut donc rester verrouillé.

## Connecter votre agent

1. Ouvrez **Connecter un agent** dans la barre latérale et cliquez sur **Créer une clé**.
2. Donnez un nom à la clé, puis choisissez ce que l’agent peut faire, dans quels projets, et combien de temps la clé est valable.
3. Cliquez sur **Créer la clé**. NARN ne l’affiche qu’une seule fois.
4. Choisissez votre programme et suivez les étapes indiquées. La clé y est déjà insérée.
5. Demandez à votre agent quels sont vos projets NARN. La fenêtre affiche **Connecté** dès que la première requête est arrivée.

Créez une clé par programme, pour pouvoir les supprimer séparément.

## Ce que vous pouvez lui demander

Dites-le avec vos propres mots, par exemple :

* « Montre-moi mes projets NARN et ce qu’il reste à traduire. »
* « Traduis en français les textes qui manquent encore dans mon projet Island Quest. »
* « Vérifie les traductions allemandes d’Island Quest et corrige les erreurs. »
* « Ajoute les noms de mes personnages au glossaire d’Island Quest. »

Pour chaque texte, votre agent reçoit le contexte que vous avez noté et les termes correspondants des [glossaires](guide:usage-glossary) activés. Plus ces informations sont complètes, meilleures sont ses traductions.

## Ce que l’agent peut faire

Il peut toujours lire. Pour le reste, c’est vous qui décidez en créant la clé :

* **Traduire des textes** — écrire et corriger des traductions.
* **Modifier le glossaire et le contexte** — ajouter des termes et noter ce qu’il faut savoir sur un texte.
* **Créer des projets et importer des textes** — et aussi modifier les paramètres d’un projet.
* **Approuver des traductions** — marquer comme révisées les traductions d’autres personnes. Les textes écrits par un agent attendent toujours l’approbation d’une personne.

Dans un projet que quelqu’un partage avec vous, votre agent ne peut rien faire de plus que vous.

## Vérifier son travail

* **Activité** liste ce que chaque agent a enregistré, avec le nom de sa clé. **Annuler** rétablit les textes d’avant, sauf ceux que quelqu’un a modifiés ou approuvés depuis.
* Tout ce qu’il a écrit vous attend dans **Révision manuelle**.
* L’onglet [Sauvegarde](guide:usage-backup) contient une copie du projet tel qu’il était avant que l’agent n’importe des textes ou ne modifie le glossaire, le contexte ou les paramètres.

## Prolonger ou supprimer une clé

Une clé cesse de fonctionner à la fin de la durée que vous avez choisie. **Prolonger** lui donne plus de temps, et votre agent continue avec la même clé. **Supprimer** la rend immédiatement inutilisable.

## Ce que voit votre agent

Votre agent lit les textes de tous les projets auxquels sa clé donne accès et les envoie à l’entreprise qui fait fonctionner son modèle. Cela vaut aussi pour les textes que d’autres personnes écrivent dans des projets partagés.

<!-- local-only -->

## Sur votre propre ordinateur

Seuls les programmes du même ordinateur peuvent accéder à la version locale, votre agent doit donc lui aussi fonctionner sur cet ordinateur. Ici, la clé ne protège rien, car n’importe quel programme de cet ordinateur peut utiliser NARN sans clé.

<!-- /local-only -->
