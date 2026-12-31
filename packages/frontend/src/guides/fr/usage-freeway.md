# NARN Freeway

## Vue d'ensemble

**NARN Freeway** est un pool partagé de modèles d'IA en offre gratuite vers lesquels l'application achemine le travail automatiquement — sans carte bancaire. Les clés des fournisseurs restent les vôtres ; ce que Freeway apporte, c'est la comptabilité. Il suit le quota gratuit restant de chaque fournisseur, choisit un modèle pour chaque lot, et passe au suivant dès qu'un modèle est limité en fréquence ou épuisé pour la journée.

Pointez le routage vers Freeway et vous ne choisissez plus jamais de modèle : le travail Freeway n'a ni réglage de modèle ni effort de raisonnement, car le choix se fait lot par lot, langue par langue, parmi ce que le pool peut servir à cet instant.

## L'activer

Un projet tout neuf, sans règle de routage, propose un bouton **Laissez NARN Freeway s'occuper de tout** dans l'onglet [Routage](guide:usage-routing) — un clic crée une règle fourre-tout pointant vers le pool gratuit. Même sans ce clic, un projet sans aucune règle est traduit via Freeway tant que vous n’avez pas choisi de fournisseur.

Sinon, choisissez **NARN Freeway** comme n'importe quel autre fournisseur : dans le sélecteur simple de l'onglet Routage pour lui envoyer tout le projet, ou comme module d'une règle précise en **Avancé** pour l'utiliser sur certaines langues et un fournisseur payant sur d'autres.

Deux conditions d'abord : au moins un fournisseur gratuit doit avoir dans le [coffre de credentials](guide:usage-vault) une clé que Freeway a le droit d'utiliser, et le coffre doit être déverrouillé — tant qu'il est verrouillé, tous les fournisseurs Freeway apparaissent comme dépourvus de clé.

## Les fournisseurs qu'il utilise

Freeway puise dans les offres gratuites des fournisseurs que vous avez déjà configurés en modules. Aujourd'hui, il sait utiliser :

* **Gemini** — la plus grosse allocation gratuite, et la source de la plupart des modèles les plus solides du pool.
* **Groq** — rapide, avec un nombre de requêtes quotidien généreux.
* **OpenRouter** — les modèles gratuits qu'il héberge.
* **DeepL** — l'allocation mensuelle de caractères de son offre gratuite, pour la traduction automatique classique.

<!-- local-only -->

* **GitHub Copilot** — si vous avez un abonnement Copilot.

<!-- /local-only -->

Un fournisseur auquel vous n'avez pas donné de clé est simplement ignoré. Ajouter une clé de plus élargit le pool et réduit le risque qu'une exécution doive attendre.

## Éviter les frais

Freeway utilise les offres gratuites des fournisseurs, mais c’est votre clé qui détermine si vous payez. Une clé Gemini d’un projet Google Cloud dont la facturation est activée entraîne des frais, tout comme une clé Groq d’un compte avec un forfait payant. Chez DeepL, seules les clés qui se terminent par « :fx » sont gratuites.

Le plus sûr est une clé gratuite que seul Freeway utilise. Vous pouvez en ajouter une pour Gemini et une pour Groq :

1. Ouvrez le [coffre de credentials](guide:usage-vault) et choisissez **Simple**.
2. Sous **Clé pour NARN Freeway**, cliquez sur **Ajouter une clé gratuite**.
3. Collez la clé et cliquez sur **Ajouter**. Saisissez ensuite votre **mot de passe du coffre** et cliquez sur **Enregistrer**.

Freeway n’utilise alors que cette clé pour le fournisseur. Assurez-vous qu’elle est vraiment gratuite : NARN la marque toujours comme **Offre gratuite** et ne peut pas le vérifier.

* Si vous avez choisi une instance pour le fournisseur dans le panneau **NARN Freeway**, Freeway continue d’utiliser celle-ci. Choisissez-y **Automatique** avant d’ajouter la clé. Tant que la nouvelle clé n’est pas enregistrée, Freeway peut utiliser votre clé **Default**. Si cette clé est payante, marquez-la d’abord comme **Payante**, sinon vous payez.
* Si NARN dit que Freeway n’utilise pas encore la clé, cliquez sur **Réessayer**. Si le message a disparu, choisissez l’instance **NARN Freeway** pour le fournisseur dans le panneau **NARN Freeway**. Si elle n’y est pas, ajoutez la clé à nouveau. Tant que cela n’a pas marché, Freeway peut utiliser une autre de vos clés, et si celle-ci est payante mais n’est pas marquée, vous payez.
* Marquez aussi vos autres clés comme **Offre gratuite** ou **Payante**. Freeway ne touche pas aux clés payantes, mais il peut utiliser une clé non marquée. OpenRouter est l’exception, car Freeway n’utilise que ses modèles gratuits, qui ne coûtent rien, quelle que soit la clé.

Dans **Avancé**, vous pouvez aussi choisir une instance pour Freeway. Dans **Configuration globale**, cliquez sur **Ajouter une instance** chez le fournisseur, choisissez la clé gratuite dans le champ **Clé**, puis sélectionnez cette instance dans le menu déroulant du fournisseur, dans le panneau **NARN Freeway**. Freeway n’utilise alors que cette instance. Si sa clé manque ou est refusée, Freeway exclut le fournisseur et le panneau vous dit pourquoi.

Si vous retirez la clé de NARN Freeway, le fournisseur repasse à **Automatique** sur tous vos appareils. Freeway peut alors utiliser une autre de vos clés qui n’est pas marquée comme **Payante**, en général **Default**. Si cette clé n’est pas marquée mais qu’elle est payante, vous payez : marquez donc vos clés avant. Si Freeway ne doit pas du tout utiliser le fournisseur, choisissez **Désactivé** dans le panneau.

## Surveiller le pool

Le panneau **NARN Freeway** de l'écran de configuration montre tout le pool d'un coup d'œil : la clé de chaque fournisseur et, par modèle, son **État**, le quota **Restant**, la **Prochaine réinitialisation** et trois scores de 0 à 100 — qualité de **Traduction**, **Vitesse** et **Global** —, suivis du **Taux de réussite** récent par langue. Un modèle trop lent pour le travail par lots affiche **Trop lent** au lieu d'un score de vitesse, et **Non mesuré** signifie que NARN n'a pas encore de données sur lui.

Deux réglages se trouvent au-dessus de la liste des fournisseurs. **Prioriser** choisit comment le pool arbitre entre qualité et vitesse : **Qualité** favorise la qualité de traduction et n'utilise la vitesse que pour départager, **Équilibré** (par défaut) évite les modèles lents lorsqu'un bon modèle plus rapide est disponible, et **Vitesse** favorise les modèles plus rapides tout en protégeant la qualité de traduction. **Toujours continuer avec des modèles de moindre qualité** détermine ce qui se passe lorsqu'il ne reste que des modèles plus faibles — voir ci-dessous.

La ligne de chaque fournisseur montre le nom de la clé que Freeway utilise, avec à côté **Offre gratuite** ou **Payante**. **Default** est la clé de toutes les instances qui n'en ont pas d'autre. Freeway utilise aussi les clés non marquées, c'est pourquoi la ligne vous demande de quel type est la clé. **Ouvrir le coffre** vous mène à cette clé.

Chaque fournisseur a aussi, juste à côté, un menu déroulant qui contrôle comment Freeway l'utilise. Si vous choisissez une instance, Freeway utilise celle-ci et aucune autre. **Automatique** prend d'abord l'instance par défaut du fournisseur, puis celles qui utilisent la clé **Default**, et jamais une autre qui a sa propre clé. Si vous avez choisi une clé pour l'instance par défaut et que cette clé manque, Freeway exclut le fournisseur jusqu'à ce que vous l'ajoutiez. Si vous avez ajouté une clé rien que pour Freeway, l'instance **NARN Freeway** est sélectionnée ici. **Désactivé** retire complètement le fournisseur du pool — sans éteindre le module ailleurs. Le menu déroulant n'oriente que les choix automatiques du pool, et c'est un réglage propre à votre compte : une règle de routage qui désigne directement le fournisseur continue de l'utiliser, et toute autre personne qui travaille sur vos projets avec son propre routage suit ses propres réglages Freeway. Une traduction ou une révision par IA déjà en cours cesse, dès son lot suivant, d'utiliser un fournisseur que vous venez de désactiver ; les autres exécutions déjà démarrées peuvent se terminer sur le modèle avec lequel elles ont commencé. Repasser un fournisseur désactivé en Automatique (ou sur une instance nommée) reprend exactement là où il s'était arrêté.

En **mode Simple**, il n'y a pas de panneau. Dans l'onglet **Configuration**, la carte **Fournisseur de traduction** montre alors quels fournisseurs Freeway utilise, et pourquoi il ne peut pas utiliser une clé.

L'état d'un modèle est l'un des suivants :

* **Prêt** — utilisable tout de suite.
* **En refroidissement** — brièvement limité en fréquence ; il revient tout seul.
* **Épuisé pour aujourd'hui** — l'allocation quotidienne est consommée, et le panneau indique quand elle se réinitialise.
* **Module désactivé** — la clé est enregistrée mais le module est éteint. Le panneau propose de l'activer.
* **Désactivé pour Freeway** — vous avez désactivé ce fournisseur pour le pool depuis son menu déroulant ; le reste du module n'est pas touché.
* **Pas de clé** — il n'y a pas ici de clé que Freeway pourrait utiliser.
* **Identifiants invalides** — la clé a été refusée. Remplacez-la ou cliquez sur **Réessayer**.
* **Exclu** — Freeway ne peut pas utiliser la clé de ce fournisseur. La ligne du fournisseur dit pourquoi.

## Quand le quota gratuit est épuisé

Une exécution qui épuise le pool n'échoue pas. Elle passe en **En attente de quota gratuit**, garde les paires qu'il lui reste, et repart d'elle-même dès qu'un fournisseur voit son allocation réinitialisée — vous pouvez la laisser et revenir plus tard.

Si vous préférez ne pas attendre, ouvrez l'exécution dans l'onglet [Activité](guide:usage-activity) et utilisez **Reprendre maintenant avec…** pour terminer les paires restantes avec un fournisseur payant, ou **Réessayer avec le quota gratuit** pour retenter le pool immédiatement.

## Quand il ne reste que des modèles plus faibles

Certains textes demandent un modèle plus solide que ceux qui restent gratuits. Lorsque les modèles restants sont en dessous de la qualité dont une exécution a besoin, l'exécution se met en **pause** et sa carte dans l'onglet [Activité](guide:usage-activity) l'indique, en nommant le meilleur modèle restant et, quand elle peut le savoir, à peu près quand de meilleurs se libéreront. Vous pouvez continuer à attendre, **Annuler l’exécution**, ou choisir **Continuer…** pour terminer avec les modèles de moindre qualité ; ce choix s'applique au reste de cette exécution, et les chaînes qu'elle produit sont marquées pour que vous puissiez les retrouver et les relire plus tard. Activez **Toujours continuer avec des modèles de moindre qualité** dans le panneau Freeway pour éviter la pause — les exécutions se terminent alors sans rien demander, et ces chaînes restent marquées.

## Niveaux de qualité, et n'améliorer que le nécessaire

Les modèles gratuits ne se valent pas, aussi chacun porte-t-il un **niveau de qualité** de 1 à 4, le 4 étant le plus solide. Chaque traduction enregistre le niveau du modèle qui l'a produite, ce qui fait du « tout traduire gratuitement » une première passe exploitable :

1. Lancez une traduction Freeway avec des clés de l'offre gratuite sélectionnées.
2. Dans l'onglet **Traductions**, filtrez sur **Sous le niveau** pour voir ce qu'un modèle plus faible a traité.
3. Sélectionnez ces entrées et utilisez **Retraduire sous le niveau** pour refaire uniquement celles-là avec un meilleur fournisseur.

La retraduction payante se limite ainsi aux entrées qui en ont besoin.

## Où Freeway fonctionne aussi

Freeway ne sert pas qu'à traduire. Il est également disponible comme module pour la **révision par IA**, la **révision de la source** et la **génération de glossaires** et de **catégories** — dans chaque cas il choisit le meilleur modèle gratuit pour la tâche et masque les réglages de modèle et d'effort de raisonnement, puisqu'il n'y a rien à choisir. Si Freeway exclut la clé dont il aurait besoin, la boîte de dialogue vous dit pourquoi. Voir [Révision par IA](guide:usage-ai-review), [Glossaire](guide:usage-glossary) et [Catégorie](guide:usage-category).
