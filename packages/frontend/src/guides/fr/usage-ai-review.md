# Révision par IA

## Aperçu

Au-delà des contrôles LQA automatiques, l’application peut faire appel à un modèle d’IA pour réviser votre contenu. Il existe deux onglets de révision par IA plus une file de révision manuelle. Toute révision par IA nécessite le coffre de credentials déverrouillé et un fournisseur d’IA capable de réviser (DeepL ne l’est pas). En **mode Simple**, il est activé quand vous configurez le fournisseur ; en **mode Avancé**, il s’active dans **Configuration globale**.

## Révision IA de traduction

L’onglet **Révision IA de traduction** fait noter les traductions terminées par une IA évaluatrice, sur l’**exactitude, la fluidité, la terminologie et le ton**.

* Cliquez sur **Réviser la dernière exécution** pour évaluer la dernière exécution de traduction terminée (ou lancez une révision depuis une exécution précise dans l’onglet **Activité**).
* Parcourez les résultats signalés ; chaque verdict affiche la source, la traduction, un **score**, et souvent une **suggestion**.
* **Appliquer** une suggestion pour remplacer la traduction, ou **Appliquer toutes les suggestions** pour toutes les appliquer en une seule fois. Un avertissement apparaît si une suggestion risque de supprimer des balises, des espaces réservés ou des sauts de ligne.

## Vérifier les avertissements avec l’IA

Une traduction correcte peut quand même recevoir un avertissement, par exemple quand elle écrit un nombre en toutes lettres. Avec **Vérifier avec l’IA**, sous les avertissements d’une traduction, une IA vous dit s’ils sont justifiés.

* **Ce texte uniquement** vérifie un seul texte. **Toute la traduction** révise toutes les traductions et vérifie aussi tous leurs avertissements.
* Choisissez le module, et aussi le modèle si vous utilisez votre propre fournisseur d’IA. Cliquez ensuite sur **Vérifier**. Rien n’est envoyé avant. La vérification utilise votre propre fournisseur d’IA ou NARN Freeway et compte dans ses limites, comme toute révision par IA.
* La réponse s’affiche dans l’onglet **Révision IA de traduction** : **Fausse alerte** ou **Avertissement justifié**, avec la raison. Si l’IA trouve une erreur, elle suggère une correction. Même sans erreur, elle peut proposer une version sans avertissement.
* L’IA donne seulement son avis. Elle n’ignore jamais un avertissement et ne modifie jamais un texte d’elle-même : c’est vous qui le faites avec **Ignorer** ou **Appliquer la suggestion**.
* Une réponse ne vaut que pour le texte que l’IA a vu. Si vous modifiez le texte, l’ancienne réponse reste lisible.

Seul le propriétaire du projet voit le bouton, et pas sur mobile. Il n’apparaît pas pour les erreurs qui bloquent une traduction ni pour Pseudo Test. Si le texte contient des modifications non enregistrées, enregistrez-le d’abord.

## Révision IA de la source

L’onglet **Révision IA de la source** vérifie le **texte source lui-même** — elle est indicative uniquement et ne modifie jamais les traductions.

1. Choisissez les vérifications à lancer : **faute de frappe**, **grammaire**, **terminologie**, **clarté** et contenu **non sûr**.
2. Choisissez le **module** et le **modèle**, ainsi que, en option, la **langue de réponse** pour les constats.
3. Cliquez sur **Lancer la révision**. Elle s’exécute en arrière-plan — suivez sa progression dans l’onglet **Activité**.
4. Passez en revue chaque constat et cliquez sur **Approuver** ou **Ignorer** ; une réécriture suggérée de la source peut être copiée.

## Révision manuelle

L’onglet **Révision manuelle** est une file de révision humaine. Les traductions marquées **À réviser** (ou **Signalées**) y apparaissent ; vous pouvez les **Approuver**, les **Modifier**, les **Signaler**, les **Retraduire**, ou demander une **rétrotraduction** vers la source à titre de référence. Des raccourcis clavier accélèrent le travail : `↑`/`↓` pour se déplacer, `a` pour approuver, `e` pour modifier. Trois vues permettent de changer de file : **À réviser**, **Des orphelins** (les traductions issues de l’onglet **Orphelins** ; elles figurent aussi dans **À réviser**) et **Signalées**.
