# NARN for your agent

Let your own agent translate and review the texts of your Miliastra Wonderland stages in [NARN](https://github.com/zercade-dev/app-narn). It reads the strings of a project together with their context and your glossaries, saves what it writes, and leaves everything for you or your team to review.

It works with the model of your agent. The AI providers you connected in NARN aren't used.

## Claude Code

You need Git and a current version of Claude Code (`claude update`). Reading stage files also needs Node 20 or newer.

1. Open "Connect an agent" in NARN and create a key.
2. Install the plugin:

   ```
   claude plugin install narn --marketplace zercade-dev/app-narn@main
   ```

3. In Claude Code, type `/plugin configure narn@narn` and enter the address of your NARN and the key.

Then say what you need, for example: "Translate my project Island Quest into Spanish and Japanese."

To update the plugin later, run `claude plugin update narn@narn`.

## Other programs

"Connect an agent" in NARN also shows the setup for Codex, Cursor, VS Code and others.

The skills come separately. In Codex you get them with the plugin:

```
codex plugin marketplace add zercade-dev/app-narn@main
codex plugin add narn@narn
```

For other programs, copy the folders in `skills/` to `.agents/skills/` in your home folder. They follow the open [Agent Skills](https://agentskills.io) format, which Cursor and many others read.

## What is inside

| Name                        | For                                                                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `narn-translate-game-texts` | translating a project, small or very large                                                                                   |
| `narn-translator`           | subagent that takes a share of a large project                                                                               |
| `gil-stage-files`           | reading the texts of a stage file (`.gil`) without the editor, and those of an asset (`.gia`, not tried with a real one yet) |

For everything else, such as reviewing translations, searching strings or adding notes, the tools of NARN explain themselves. Just ask your agent.

## Good to know

- Your agent reads the texts of the projects its key can reach and sends them to the company that runs its model.
- "Activity" in NARN lists the translations an agent saved, and "Revert" takes them back. Before an agent changes your glossary, context or settings, NARN makes a backup.
- A key ends on the day you choose. You can delete it at any time.

NARN is a fan-made tool. It isn't affiliated with or endorsed by HoYoverse.
