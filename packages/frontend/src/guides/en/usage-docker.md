# Docker Usage

## Overview

The app ships as a Docker image plus a `docker-compose.yml` that brings up **two services**: the `app` (which serves both the API and the built UI on one port) and a **required** `postgres` database. Storage is Postgres-everywhere, so the server will not boot without it. By default `docker compose up` pulls the published `:main` image (`ghcr.io/zercade-dev/narn:main`) from GHCR and starts an official Postgres 17 alongside it.

Do you use an AI agent, such as Claude Code or Codex? It can install NARN for you. [Connect an Agent](guide:usage-connect-agent) explains what to tell it.

## Prerequisites

* **Docker** and **Docker Compose** installed.
* The app image is built for **amd64** only. On Apple Silicon it still runs — Docker executes it via emulation.
* The image is public, so you don't have to log in. If the download is refused with "denied", an old login is in the way: run `docker logout ghcr.io` and try again.

## Running

From the folder that contains `docker-compose.yml` — a [downloaded copy](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) of that one file is enough, or the top level of the NARN source:

```
docker compose up
```

Compose starts Postgres first, waits for its healthcheck, then starts the app. Once the app is healthy, open it at `http://localhost:3001`.

The stack uses two named volumes so your data survives restarts:

* **`translator-db`** — the Postgres data directory, where your **projects** and **translation memory** live.
* **`translator-data`** — the local vault file plus per-project backups and auto-snapshots.

Postgres publishes no host port and sits on an internal Docker network, so it is reachable only by the app container.

## Updating

From the same folder:

```
docker compose pull
docker compose up
```

The first command downloads the newest version, the second one starts it. Your projects stay.

## Changing the host port

The container always listens on port **3001** inside Docker. The compose file maps it to the same port on your machine:

```
ports:
  - "127.0.0.1:3001:3001"
```

If port 3001 is already in use, change the **left (host) side** of the mapping — the part before the second colon. For example, to serve on port 8000:

```
ports:
  - "127.0.0.1:8000:3001"
```

Then the app is reachable at `http://localhost:8000`.

Do **not** change the `HOST` or `PORT` environment variables — those are container-internal (the server binds `0.0.0.0:3001` inside the container so Docker can forward to it). Only the host side of the `ports` mapping controls the address on your machine.

The `127.0.0.1:` prefix keeps the app bound to loopback, preserving the single-user, local-only posture. Leave it in place unless you have a deliberate reason to expose the app.

## Using an AI model on your computer

Inside Docker, `localhost` is the container and not your computer. To use a model that runs on your computer (for example with Ollama), change two settings of the **Generic AI** module:

* Set **Base URL** to `http://host.docker.internal:11434/v1` (LM Studio normally uses port 1234 instead of 11434).
* Turn on **Allow insecure HTTP**.

On **Linux**, two more things are needed:

* Your `docker-compose.yml` contains these two lines in the `app` service, between `networks` and `environment`. If your copy is older, add them and run `docker compose up -d`:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Your AI server accepts connections from Docker, not only from `localhost`. For Ollama, set `OLLAMA_HOST=0.0.0.0` in its system service and restart it ([Ollama explains how](https://docs.ollama.com/faq)). For LM Studio, turn on **Serve on Local Network**.

If a firewall runs on your computer, it must allow connections from Docker to the port of the AI server. Without a firewall, other devices in your network can reach the AI server too.
