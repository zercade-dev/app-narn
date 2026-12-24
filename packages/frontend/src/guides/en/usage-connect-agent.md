# Connect an Agent

## Overview

If you work with an AI agent, such as Claude Code or Codex, you can connect it to NARN. It then translates texts, looks after your glossary and creates projects for you, and you review its work here as usual.

The agent works with its own AI model. The provider keys in your [vault](guide:usage-vault) aren't used, so the vault can stay locked.

## Connecting your agent

1. Open **Connect an agent** in the sidebar and click **Create key**.
2. Give the key a name and choose what the agent may do, in which projects, and how long the key works.
3. Click **Create key**. NARN shows the key only this once.
4. Pick your program and follow its steps. The key is already filled in.
5. Ask your agent for your NARN projects. The window says **Connected** as soon as the first request has arrived.

Make one key for each program, so that you can delete them separately.

## What to ask for

Use your own words, for example:

* "Show me my NARN projects and what still has to be translated."
* "Translate the missing French texts in my project Island Quest."
* "Check the German translations in Island Quest and correct the mistakes."
* "Add the names of my characters to the glossary of Island Quest."

For each text, your agent gets the context you noted and the matching terms from the [glossaries](guide:usage-glossary) that are switched on. The more you have filled in there, the better its translations get.

## What the agent may do

It can always read. You decide about the rest when you create the key:

* **Translate texts** — write and correct translations.
* **Edit glossary and context** — add terms, and write down what's worth knowing about a text.
* **Create projects and import texts** — also change the settings of a project.
* **Approve translations** — mark translations of other people as reviewed. Texts an agent wrote always wait for a person.

In a project that somebody shares with you, your agent can do no more than you can.

## Checking its work

* **Activity** lists what each agent saved, with the name of its key. **Revert** puts the texts from before back, except those that somebody changed or approved after the run.
* Everything it wrote waits for you in **Manual review**.
* The [Backup](guide:usage-backup) tab has a copy of the project from before the agent imported texts or changed the glossary, context or settings.

## Extending and deleting a key

A key stops working when its time is up. **Extend** gives it more time, and your agent goes on with the same key. **Delete** stops it at once.

## What your agent sees

Your agent reads the texts of all projects its key can reach and sends them to the company that runs its model. That includes texts other people write in shared projects.

<!-- local-only -->

## On your own computer

Only programs on the same computer can reach the local version, so your agent has to run there, too. The key doesn't protect anything here, because every program on this computer can use NARN without one.

<!-- /local-only -->
