# NARN for your agent

Let your own agent translate and review the texts of your Miliastra Wonderland stages in [NARN](https://github.com/zercade-dev/app-narn). It reads the strings of a project together with their context and your glossaries, saves what it writes, and leaves everything for you or your team to review.

It works with the model of your agent and can't use the AI providers you connected in NARN. If you'd rather translate with those, let your agent import the texts, click **Translate selected** in NARN yourself, and have your agent fetch the translations when they're done.

## Before you start

Your agent works in the local version of NARN, so that one has to run on the same computer. [Two commands](../../README.md#two-ways-to-use-it) start it with Docker.

Your agent can also do all of this for you, from Docker to the first project. Tell it: "Read https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md and set up NARN for me step by step."

"Connect an agent" in the sidebar of this NARN shows the setup for your program, with the right address already filled in. There you can also connect it to the web version: NARN then keeps copies of your projects from there on your computer and syncs them, while others go on working on them.

## Claude Code

You need Git and a current version of Claude Code (`claude update`).

```
claude plugin install narn --marketplace zercade-dev/app-narn@main
```

If your NARN has another address than `http://127.0.0.1:3001`, type `/plugin configure narn@narn` in Claude Code and enter it there.

Then say what you need, for example: "Translate my project Island Quest into Spanish and Japanese."

To update the plugin later, run `claude plugin update narn@narn`.

## Codex

```
codex mcp add narn --url http://127.0.0.1:3001/mcp
codex plugin marketplace add zercade-dev/app-narn@main
codex plugin add narn@narn
```

The first command connects NARN, the other two bring the skill.

## Other programs

"Connect an agent" also shows the setup for Cursor, VS Code and others. The skill comes separately: copy the folder in `skills/` to `.agents/skills/` in your home folder. It follows the open [Agent Skills](https://agentskills.io) format, which Cursor and many others read.

## What is inside

| Name                        | For                                            |
| --------------------------- | ---------------------------------------------- |
| `narn-translate-game-texts` | translating a project, small or very large     |
| `narn-translator`           | subagent that takes a share of a large project |

For everything else, such as reviewing translations, syncing, searching strings or adding notes, the tools of NARN explain themselves. Just ask your agent.

## Good to know

- Your agent reads the texts of all projects in the NARN on your computer and sends them to the company that runs its model.
- "Activity" in NARN lists what an agent did, and "Revert" takes back its translations and approvals. Before an agent changes your glossary, context or settings, NARN makes a backup.
- If somebody changes a text in the web version that your agent changes at the same time, no text gets lost. Your agent shows you both, and you decide.

NARN is a fan-made tool. It isn't affiliated with or endorsed by HoYoverse.
