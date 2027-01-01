# Utilisation de Docker

## Aperçu

L’application est distribuée sous forme d’une image Docker accompagnée d’un `docker-compose.yml` qui démarre **deux services** : `app` (qui sert à la fois l’API et l’interface compilée sur un seul port) et une base de données `postgres` **requise**. Le stockage repose entièrement sur Postgres, donc le serveur ne démarre pas sans elle. Par défaut, `docker compose up` récupère l’image publiée `:main` (`ghcr.io/zercade-dev/narn:main`) depuis GHCR et démarre à ses côtés un Postgres 17 officiel.

Vous utilisez un agent IA, comme Claude Code ou Codex ? Il peut installer NARN pour vous. Le guide [Connecter un agent](guide:usage-connect-agent) explique quoi lui dire.

## Prérequis

* **Docker** et **Docker Compose** installés.
* L’image de l’application est compilée pour **amd64** uniquement. Sur Apple Silicon, elle fonctionne quand même — Docker l’exécute par émulation.
* L’image est publique, vous n’avez donc pas besoin de vous connecter. Si le téléchargement est refusé avec « denied », une ancienne connexion en est la cause : exécutez `docker logout ghcr.io`, puis réessayez.

## Lancer l’application

Depuis le dossier contenant `docker-compose.yml` — une [copie téléchargée](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) de ce seul fichier suffit, ou la racine des sources de NARN :

```
docker compose up
```

Compose démarre d’abord Postgres, attend son bilan de santé, puis démarre l’application. Une fois l’application saine, ouvrez-la sur `http://localhost:3001`.

La pile utilise deux volumes nommés pour que vos données survivent aux redémarrages :

* **`translator-db`** — le répertoire de données Postgres, où vivent vos **projets** et votre **mémoire de traduction**.
* **`translator-data`** — le fichier de coffre local, plus les sauvegardes et instantanés automatiques par projet.

Postgres ne publie aucun port hôte et réside sur un réseau Docker interne, il n’est donc joignable que par le conteneur de l’application.

## Mettre à jour

Depuis le même dossier :

```
docker compose pull
docker compose up
```

La première commande télécharge la dernière version, la seconde la démarre. Vos projets sont conservés.

## Changer le port hôte

Le conteneur écoute toujours sur le port **3001** à l’intérieur de Docker. Le fichier compose le fait correspondre au même port sur votre machine :

```
ports:
  - "127.0.0.1:3001:3001"
```

Si le port 3001 est déjà utilisé, changez le **côté gauche (hôte)** de la correspondance — la partie avant le deuxième deux-points. Par exemple, pour servir l’application sur le port 8000 :

```
ports:
  - "127.0.0.1:8000:3001"
```

L’application est alors joignable sur `http://localhost:8000`.

Ne changez **pas** les variables d’environnement `HOST` ou `PORT` — elles sont internes au conteneur (le serveur se lie à `0.0.0.0:3001` à l’intérieur du conteneur pour que Docker puisse rediriger vers lui). Seul le côté hôte de la correspondance `ports` contrôle l’adresse sur votre machine.

Le préfixe `127.0.0.1:` maintient l’application liée à la boucle locale, préservant sa posture mono-utilisateur et locale uniquement. Laissez-le en place, sauf si vous avez une raison délibérée d’exposer l’application.

## Utiliser un modèle d’IA sur votre ordinateur

Dans Docker, `localhost` désigne le conteneur et non votre ordinateur. Pour utiliser un modèle qui tourne sur votre ordinateur (par exemple avec Ollama), modifiez deux réglages du module **Generic AI** :

* Indiquez `http://host.docker.internal:11434/v1` dans **Base URL** (LM Studio utilise normalement le port 1234 au lieu de 11434).
* Activez **Allow insecure HTTP**.

Sous **Linux**, deux autres conditions sont nécessaires :

* Votre `docker-compose.yml` contient ces deux lignes dans le service `app`, entre `networks` et `environment`. Si votre copie est plus ancienne, ajoutez-les et lancez `docker compose up -d` :

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Votre serveur d’IA accepte les connexions depuis Docker, pas seulement depuis `localhost`. Pour Ollama, définissez `OLLAMA_HOST=0.0.0.0` dans son service système et redémarrez-le ([Ollama explique comment faire](https://docs.ollama.com/faq)). Pour LM Studio, activez **Serve on Local Network**.

Si un pare-feu est actif sur votre ordinateur, il doit autoriser les connexions depuis Docker vers le port du serveur d’IA. Sans pare-feu, les autres appareils de votre réseau peuvent aussi accéder au serveur d’IA.
