# Connect an Agent

## Overview

If you work with an AI agent, such as Claude Code or Codex, you can connect it to NARN. It then imports and translates texts, looks after your glossary and creates projects for you, and you review its work as usual.

The agent works with its own AI model. The provider keys in your [vault](guide:usage-vault) aren't used, so the vault can stay locked.

Who translates is up to you. Your agent can do it, or you do it in NARN and your agent only keeps the source texts up to date. Both ways are right, see **Two ways to translate** below.

Your agent works in the local version of NARN, on your own computer. If your projects are in the web version, everybody can go on working there. The local version keeps copies of them and syncs them.

## Connecting your agent

Your agent can do most of this for you. Tell it:

"Read https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md and set up NARN for me step by step."

It installs NARN, connects itself, and tells you what you have to do yourself. If you'd rather do it on your own:

1. Install NARN on the computer where your agent runs. [Docker Usage](guide:usage-docker) explains how.
2. Open it and choose **Connect an agent** in the sidebar.
3. Under **Set up your agent**, pick your program and follow its steps. It doesn't need a key.
4. Ask your agent for your NARN projects.

## Projects from the web version

1. In the web version, open **Connect an agent** and click **Create key**.
2. Give the key a name and choose what it allows, in which projects, and how long it works.
3. Click **Create key** and copy the link. NARN shows it only this once.
4. In the NARN on your computer, open **Connect an agent**, paste the link under **Projects from the web version** and click **Connect**.

Your agent now finds these projects, too, and gets a copy of one as soon as it works on it. With **Fetch** you get a copy yourself.

Make one key for each computer, so that you can delete them separately.

## What a key allows

It can always read. You decide about the rest when you create it:

* **Translate texts**: write and correct translations.
* **Edit glossary and context**: add terms, and write down what's worth knowing about a text.
* **Create projects and import texts**: also change the settings of a project.
* **Approve translations**: for the texts you review on your computer. NARN's tools never let an agent approve what an agent wrote.

In a project that somebody shares with you, a key allows no more than you can do there yourself.

A key stops working when its time is up. **Extend** gives it more time, and nothing changes on your computer. **Delete** stops it at once.

## Staying in sync

* Translations from your computer are in the web version a few seconds later. NARN also gets what others have changed there.
* In a copy, you can change translations. The glossary, context and settings can only be changed in the web version. Your agent can do that for you if the key allows it.
* Without a connection you can go on working. NARN sends everything as soon as it can.
* **Stop syncing** lets you delete the copy or keep it as a project of its own.

## When somebody else changes the same text

It can happen that somebody changes a translation in the web version while you or your agent change it on your computer. No text gets lost: the one in the web version counts for now, and yours is kept next to it as a conflict.

* The line above the project tells you how many conflicts there are. Click on the number to see both texts, who changed the text in the web version and when. Then choose which one stays.
* Your agent can do this with you, too. It shows you the conflicts and does what you decide.

## Two ways to translate

Both ways are right. Choose the one that suits you, or use both, for example for different languages.

### Your agent translates

Ask it for the translations. It uses its own AI model, the context you noted and your glossaries, and you review the result.

### You translate in NARN

Your agent only keeps the source texts up to date. Ask it to import your new and changed texts, and then translate them yourself:

* **With a provider you connected**: open **Translations**, select the texts and click **Translate selected**. In a new project, NARN Freeway translates with your free-tier keys. To use another provider, click **Change** in the window that opens. In **Advanced** mode, you choose it in the [Routing](guide:usage-routing) tab. Your agent can't use these providers, so you start this yourself.
* **With other people**: [share the project](guide:usage-share-project) in the web version and choose the languages each person can edit.
* **By hand**: open **Translations**, click on a cell, write the text and save it.

When you're done, tell your agent. It fetches the translations, checks them if you like, and saves them as a file for the game.

If the project is in the web version, you can also translate there. For the import, the agent's key has to allow **Create projects and import texts**.

## What to ask for

Use your own words, for example:

* "Show me my NARN projects and what still has to be translated."
* "Translate the missing French texts in my project Island Quest."
* "Import texts.csv into Island Quest. I'll translate the new texts myself."
* "Check the German translations in Island Quest and correct the mistakes."
* "Add the names of my characters to the glossary of Island Quest."
* "Are there conflicts in Island Quest? Show me both texts."

For each text, your agent gets the context you noted and the matching terms from the [glossaries](guide:usage-glossary) that are switched on. The more you have filled in there, the better its translations get.

## Checking its work

* **Activity** lists what each agent did. **Revert** puts the texts from before back and takes back its approvals, except for texts that somebody changed or approved after the run.
* Everything it wrote waits for you in **Manual review**, on your computer and in the web version. If that tab isn't there, switch to **Advanced** first.
* In the web version, the bell tells you when your agent has synced a project, and when somebody has used your key to fetch a copy of one.
* Before an agent imports texts or changes the glossary, context or settings, NARN makes a [backup](guide:usage-backup). Backups of a project from the web version are in the web version.

## Sharing a project that is only on your computer

Others can only open projects of the web version. So your project has to get there first:

1. On your computer, open the project's **Backup** tab, click **Create backup**, and download it. NARN asks for the password of your [vault](guide:usage-vault). If you don't have a password yet, choose one.
2. In the web version, open the **Backup** tab, choose the file under **Restore from backup** and click **Restore**. If that section isn't there, switch to **Advanced** first. There you can [share the project](guide:usage-share-project).
3. On your computer, get a copy of it with **Fetch**, under **Connect an agent**.

From then on, work in the copy. It has a small cloud next to its name. Your old project is still there under the same name. Delete it if you don't need it any more.

## What your agent sees

Your agent can read the texts of all projects in the NARN on your computer and of those your key opens in the web version. It sends what it reads to the company that runs its model. That includes texts other people write in shared projects. If a text is in conflict, it also learns who changed it in the web version, and when.
