# Generic AI Module

## Overview

The **Generic AI** module connects to any OpenAI-compatible API — a hosted provider or a locally-run server (e.g. Ollama, LM Studio, vLLM). Its key is stored in the credential vault.

**The API key is optional.** It only matters for endpoints that require authentication (most paid cloud providers). A local server such as Ollama or LM Studio needs no key.

## Add your key to the credential vault

Provider credentials live in an encrypted **credential vault**, not in plain config. You unlock the vault once per session with a password.

1. Open **Global Config** from the sidebar.
2. If you haven't set up the vault yet, create it: choose a vault password (you will reuse it each session) and unlock it.
3. Under **Enable a module**, select **Generic AI**. When a required key is missing, the vault editor opens on the right key automatically — otherwise click **Manage** next to your vault. If you need no key, just close it.
4. If your endpoint needs a key, add it in the vault: choose **Advanced**, click **Add key** if no field is open, paste your key, click **Add**, enter your **vault password**, and click **Save**.

## Run more than one endpoint with instances

Generic AI supports **named instances**, so you can register several endpoints (for example one cloud provider and one local server) side by side. Once Generic AI is set up, pick it again in the Global Config **Enable a module** list (marked *add another*), or click **Add instance** (+) on its card. In the field **Key** you choose which key an instance uses. If an endpoint needs another key than your first one, choose **Add a new key** there. Otherwise the instance uses your key **Default**.

## Choose endpoint and model

Set the base URL and model for the module (or each instance) in its Global Config settings, then pick the model per project in the **Config** tab. **Routing rules** in the Routing tab decide which module or instance handles each language.

## Get credentials

For a **local server** (Ollama, LM Studio, vLLM), no account or key is needed — just the base URL (e.g. `http://localhost:11434/v1`).

If NARN runs in **Docker**, `localhost` is the container and not your computer. Use `http://host.docker.internal:11434/v1` instead and turn on **Allow insecure HTTP**. See [Docker Usage](guide:usage-docker) for the details, also for Linux.

For a **paid provider**, steps depend on the provider: create an account, obtain the API base URL and key, and confirm the endpoint speaks the OpenAI chat-completions format before entering the key into the vault.
