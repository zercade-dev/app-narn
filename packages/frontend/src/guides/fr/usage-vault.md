# Coffre de credentials

## Aperçu

Les clés API des fournisseurs ne sont jamais conservées dans des fichiers de configuration en clair ou des variables d’environnement. Elles vivent dans le **coffre de credentials** — un stockage chiffré qui doit être déverrouillé avant que toute traduction ou révision par IA puisse utiliser un identifiant. Vous déverrouillez une fois par session de navigateur ; les identifiants ne sont déchiffrés qu’en mémoire.

<!-- local-only -->
## Coffre par mot de passe (auto-hébergé)

Sur une installation auto-hébergée, le coffre est un fichier local chiffré. Le premier déverrouillage le crée : le mot de passe que vous choisissez devient le mot de passe du coffre, et chaque identifiant que vous enregistrez rechiffre le fichier. Le mot de passe doit comporter au moins 12 caractères et inclure une majuscule, une minuscule, un chiffre et un caractère spécial. Le mot de passe lui-même n’est jamais stocké — sans lui, le fichier ne peut pas être déchiffré. Déverrouillez depuis **Configuration globale**, ou depuis n’importe quelle carte *Coffre verrouillé*.
<!-- /local-only -->

## Coffre lié à l’appareil (cloud)

Sur la version cloud, le coffre est stocké **chiffré sur le serveur**, et son déchiffrement exige deux facteurs :

- Votre **mot de passe** — jamais stocké nulle part, ni sur le serveur ni sur l’appareil.
- Une **seconde clé** — générée dans votre navigateur lorsque vous y configurez le coffre, et conservée uniquement dans ce navigateur.

Quand vous déverrouillez, les deux facteurs transitent par la connexion chiffrée et sont combinés côté serveur pour dériver la clé de déchiffrement **en mémoire, pour votre session uniquement**. Ni l’un des facteurs ni la clé dérivée ne sont jamais écrits dans le stockage du serveur — ce qui est stocké, c’est uniquement le coffre chiffré lui-même. Ainsi, les données stockées côté serveur ne peuvent à elles seules révéler vos identifiants, et un mot de passe compromis à lui seul ne suffit pas non plus : le déverrouillage exige aussi le navigateur qui possède la seconde clé.

Si NARN affiche un bouton **Aller à la page du coffre** au lieu d’une invite de mot de passe, vous êtes sur le coffre lié à l’appareil. Sur la page du coffre, vous le configurez et le déverrouillez, vous ajoutez, modifiez et retirez des clés, et vous changez le mot de passe du coffre.

## Simple et Avancé

Il y a deux vues de vos clés. Le coffre s’ouvre dans le mode que vous utilisez dans NARN. Dans le coffre, vous pouvez passer de **Simple** à **Avancé** et inversement à tout moment.

- **Simple** montre une clé par fournisseur. Pour Gemini et Groq, vous pouvez aussi ajouter une clé gratuite que seul [NARN Freeway](guide:usage-freeway) utilise. Cela suffit à la plupart des gens.
- **Avancé** montre toutes les clés de chaque fournisseur, avec leur nom et leur type, et les instances qui les utilisent. Vous en avez besoin si vous voulez plusieurs clés pour un même fournisseur, par exemple une par compte.

<!-- local-only -->

GitHub Copilot et Generic AI n’apparaissent que dans **Avancé**.

<!-- /local-only -->

Ajoutez, modifiez ou retirez autant de clés que vous voulez. Saisissez ensuite votre **mot de passe du coffre** et cliquez sur **Enregistrer**. Rien n’est enregistré avant.

## Quelle clé une instance utilise

**Default** est la clé que toutes les instances d’un fournisseur utilisent, sauf si vous en choisissez une autre pour elles. Elle s’appelle **Default** tant que vous ne lui donnez pas un autre nom. Si vous n’avez qu’une clé pour un fournisseur, vous n’avez rien à choisir.

La clé d’une instance se choisit dans **Configuration globale**, dans le champ **Clé**. Vous le trouvez dans le formulaire qui s’ouvre quand vous cliquez sur **Ajouter une instance**, puis dans les paramètres de l’instance. Si la clé n’est pas encore dans votre coffre, choisissez **Ajouter une nouvelle clé**. Pour cela, le coffre doit être déverrouillé.

Si vous retirez une clé qu’une instance utilise, cette instance n’a plus de clé tant que vous n’ajoutez pas la sienne à nouveau ou n’en choisissez pas une autre. Elle ne passe jamais d’elle-même à **Default**.

Les instances des versions précédentes gardent la clé qu’elles avaient. Si une instance avait sa propre clé, choisissez cette clé une fois dans le champ **Clé**, même si elle est déjà sélectionnée. À partir de là, l’instance n’utilise que cette clé. Sinon, elle peut utiliser **Default** là où sa propre clé n’est pas enregistrée, par exemple sur un autre appareil. Si **Default** est payante, vous payez.

## Noms et type de clé

Vous pouvez donner un nom à chaque clé, par exemple pour distinguer deux clés du même fournisseur. Vous indiquez aussi son type : **Offre gratuite** ou **Payante**. Vous le choisissez quand vous ajoutez une clé. Si un fournisseur n’a pas d’offre gratuite, **Payante** est déjà sélectionné. Vous pouvez changer le nom et le type plus tard sans saisir la clé à nouveau. Pour les clés DeepL, il n’y a rien à indiquer : les gratuites se terminent par « :fx », et NARN s’y fie.

[NARN Freeway](guide:usage-freeway) ne touche pas aux clés marquées comme **Payante**. OpenRouter est l’exception, car Freeway n’utilise que ses modèles gratuits, qui ne coûtent rien, quelle que soit la clé. L’indication **Payante** n’arrête que Freeway : si vous choisissez le fournisseur lui-même, sa clé est utilisée, et si elle est payante, vous payez.

Le type des clés des versions précédentes n’est pas toujours indiqué. Freeway peut aussi les utiliser, et si l’une d’elles est payante, vous payez. Indiquez donc le type de toutes vos clés.

## Plusieurs appareils (cloud)

Sur la version cloud, chaque navigateur et chaque appareil a son propre coffre, avec son propre mot de passe. Une clé n’est enregistrée que sur l’appareil où vous l’avez ajoutée. Sur un nouvel appareil, vous partez d’un coffre vide et y ajoutez à nouveau vos clés. Vos instances et vos choix pour NARN Freeway sont les mêmes sur tous les appareils.

La clé d’une instance peut donc se trouver sur un appareil et pas sur un autre. Le champ **Clé** affiche alors **Absente de cet appareil** ou **Pas encore ajoutée**. Dans **Avancé**, la page du coffre nomme les instances dont la propre clé manque. Cliquez sur **Ajouter la clé** et saisissez la clé à cet endroit.

Si vous retirez la propre clé d’une instance sur un appareil, l’instance n’a pas non plus de clé sur vos autres appareils, sauf si la clé y est enregistrée. Elle n’y utilise plus **Default**, même si elle le faisait avant.

Si la clé de NARN Freeway manque, Freeway exclut le fournisseur sur cet appareil. La page du coffre vous le dit et affiche **Ajouter une clé gratuite**. Sur **Automatique**, Freeway exclut aussi le fournisseur si vous avez choisi une clé pour l’instance par défaut et que cette clé manque sur cet appareil.

Si vous avez oublié le mot de passe d’un appareil, ou si son navigateur a perdu la seconde clé, vous pouvez repartir de zéro sur cet appareil :

- Toutes les clés enregistrées pour cet appareil sont supprimées, et vous choisissez un nouveau mot de passe pour le coffre.
- Vos autres appareils gardent leurs clés et leurs mots de passe.
- Vos projets et vos instances restent.
- Les instances des versions précédentes qui avaient leur propre clé utiliseront peut-être **Default** à partir de là. Vérifiez leur champ **Clé** avant de traduire. Si **Default** est payante, vous payez.

Le bouton **Supprimer toutes les clés** de la page du coffre fait autre chose : il supprime vos clés pour tous vos appareils.

## Bon à savoir

- Personne ne peut récupérer un mot de passe du coffre perdu. Vous devez reconfigurer le coffre et y ajouter à nouveau vos clés. Sur la version cloud, cela ne concerne que l’appareil dont vous avez perdu le mot de passe.
- Tout ce que l’application journalise passe par une rédaction automatique, donc les valeurs d’identifiants n’apparaissent jamais dans les journaux.
