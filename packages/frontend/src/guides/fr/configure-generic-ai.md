# Module Generic AI

## Aperçu

Le module **Generic AI** se connecte à n’importe quelle API compatible OpenAI — un fournisseur hébergé ou un serveur exécuté localement (par exemple Ollama, LM Studio, vLLM). Sa clé est stockée dans le coffre de credentials.

**La clé API est facultative.** Elle n’importe que pour les points d’accès qui exigent une authentification (la plupart des fournisseurs cloud payants). Un serveur local comme Ollama ou LM Studio n’a pas besoin de clé.

## Ajouter votre clé au coffre de credentials

Les identifiants de fournisseur vivent dans un **coffre de credentials** chiffré, jamais dans une configuration en clair. Vous déverrouillez le coffre une fois par session, avec un mot de passe.

1. Ouvrez **Configuration globale** depuis la barre latérale.
2. Si vous n’avez pas encore configuré le coffre, créez-le : choisissez un mot de passe du coffre (que vous réutiliserez à chaque session) puis déverrouillez-le.
3. Sous **Activer un module**, sélectionnez **Generic AI**. Si une clé requise est manquante, l’éditeur du coffre s’ouvre automatiquement sur la bonne clé — sinon, cliquez sur **Gérer** à côté de votre coffre. Si vous n’avez pas besoin de clé, fermez-le simplement.
4. Si votre point d’accès a besoin d’une clé, ajoutez-la dans le coffre : choisissez **Avancé**, cliquez sur **Ajouter la clé** si aucun champ n’est ouvert, collez votre clé, cliquez sur **Ajouter**, saisissez votre **mot de passe du coffre**, puis cliquez sur **Enregistrer**.

## Faire fonctionner plusieurs points d’accès avec des instances

Generic AI prend en charge les **instances nommées**, ce qui vous permet d’enregistrer plusieurs points d’accès côte à côte (par exemple un fournisseur cloud et un serveur local). Une fois Generic AI configuré, choisissez-le à nouveau dans la liste **Activer un module** de Configuration globale (marqué *ajouter une autre*), ou cliquez sur **Ajouter une instance** (+) sur sa carte. Dans le champ **Clé**, vous choisissez la clé qu’une instance utilise. Si un point d’accès a besoin d’une autre clé que le premier, choisissez-y **Ajouter une nouvelle clé**. Sinon, l’instance utilise votre clé **Default**.

## Choisir le point d’accès et le modèle

Définissez l’URL de base et le modèle du module (ou de chaque instance) dans ses réglages de Configuration globale, puis choisissez le modèle par projet dans l’onglet **Configuration**. Les **règles de routage** de l’onglet **Routage** décident quel module ou quelle instance gère chaque langue.

## Obtenir des identifiants

Pour un **serveur local** (Ollama, LM Studio, vLLM), aucun compte ni aucune clé n’est nécessaire — seulement l’URL de base (par exemple `http://localhost:11434/v1`).

Si NARN tourne dans **Docker**, `localhost` désigne le conteneur et non votre ordinateur. Utilisez plutôt `http://host.docker.internal:11434/v1` et activez **Allow insecure HTTP**. Consultez [Utilisation de Docker](guide:usage-docker) pour les détails, y compris pour Linux.

Pour un **fournisseur payant**, la marche à suivre dépend du fournisseur : créez un compte, obtenez l’URL de base et la clé API, et vérifiez que le point d’accès parle le format de complétion de chat OpenAI avant de saisir la clé dans le coffre.
