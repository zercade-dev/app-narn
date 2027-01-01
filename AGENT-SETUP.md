# Let your AI agent set up NARN

Your AI agent can install NARN on your computer and connect itself to it. Tell it:

```text
Read https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md and set up NARN for me step by step.
```

It tells you what each step does and what you have to do yourself, such as installing Docker. So far this is only tested with Claude Code on Linux. It should also work on Windows and macOS, and with Codex, Cursor, VS Code (Copilot) and other agents that can run commands on your computer.

If you would rather do everything on your own, follow [Self-hosting NARN](docs/self-hosting.md) and then open "Connect an agent" in NARN.

**There are two ways to translate, and both are right.** Your agent can translate with its own AI model. Or it only keeps the source texts in NARN up to date, and you translate them there: with the AI providers you connected, which your agent can't use, with other people, or by hand. See [Two ways to translate](#two-ways-to-translate).

The rest of this file is for your agent.

## For the agent: how to go about it

NARN is a workbench for translating the texts of games, made for Miliastra Wonderland. Its local version runs in Docker on the person's computer, and your program connects to the MCP server in it.

- Read this file to the end before you start. If you only got a summary, download it with `curl -fsSL`.
- This only works if you can run commands on the person's own computer. If you run in the cloud, stop and tell them: they need an agent on their computer, or they install NARN on their own with <https://github.com/zercade-dev/app-narn/blob/main/docs/self-hosting.md>. If you can't tell where you run, ask.
- Some programs run commands in a sandbox. From in there, NARN and Docker can look as if they were missing, or Docker answers "permission denied". Ask the person to let you run the commands in this file outside the sandbox, one by one. They don't have to switch it off.
- Speak the person's language, in short and simple sentences. Many people who use NARN have never used Docker or a terminal.
- Go one step at a time. Say what the next step does, and ask before you install something or change a settings file.
- Every step ends with a check. Go on when it is fine. If something fails twice, show the person the message and ask, instead of trying one thing after another.
- Never ask for passwords, API keys or links that contain a key. People enter them in NARN, never in the chat.
- After a restart of the computer or your program, you may not remember this conversation. So before one, give the person a sentence they can send you afterwards, in their language. For example: "Read https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md and go on with step 2."
- In Windows PowerShell, write `curl.exe` instead of `curl`.

## Step 1: See if NARN is already running

```sh
curl -sS http://127.0.0.1:3001/api/health
curl -sS http://127.0.0.1:3001/mcp
```

| Answers                                              | What to do                                                                                                                                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{"status":"ok"}` and JSON with `"jsonrpc"`          | NARN is running and ready for agents. Go on with step 4.                                                                                                                                                   |
| `{"status":"ok"}` and a web page with the title NARN | This NARN is older than version 1.84.0 and can't work with agents yet. Offer to update it (see [Later on](#later-on)), then go on with step 4.                                                             |
| Something else                                       | Another program uses this address. Ask if NARN is already installed at another one. If it is, see [Later on](#later-on). If not, go on with step 2. In step 3, give NARN another port before you start it. |
| No connection                                        | Ask if NARN is already installed on this computer, perhaps at another address. If it is, see [Later on](#later-on). If not, go on with step 2.                                                             |

## Step 2: Check Docker

```sh
docker version
docker compose version
```

It is fine if the first answer has a part called "Server" and the second one shows a version. Otherwise:

**You run in WSL, and Docker Desktop is installed on Windows.** In Docker Desktop, the person switches on your distribution under Settings > Resources > WSL Integration. Don't install a second Docker in WSL.

**The command isn't found.** Docker is missing, and the person has to install it. Explain that NARN needs it, that it runs programs like NARN separately from the rest of the computer, and that it is free for personal use. Give them the page for their system, then wait until they tell you that Docker is installed and open:

- Windows: [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/). Windows may want a restart.
- macOS: [Docker Desktop for Mac](https://docs.docker.com/desktop/setup/install/mac-install/). There is one download for Apple silicon and one for Intel.
- Linux: [Docker Engine](https://docs.docker.com/engine/install/). The steps for their distribution there also install Docker Compose. If only that is missing, [add it](https://docs.docker.com/compose/install/linux/).

If you still can't find the command after that, the person has to restart your program.

**The "Server" part is missing.** Docker is installed, but it isn't running. Ask the person to open Docker Desktop and wait until it has started. On Linux without Docker Desktop, they run `sudo systemctl enable --now docker`. Docker then also starts by itself when the computer does. Wait a minute and do step 1 again, because an installed NARN starts together with Docker.

**"Permission denied" on Linux, also outside a sandbox.** Their user may not use Docker yet. [Docker explains](https://docs.docker.com/engine/install/linux-postinstall/) how to change that. Tell them that this gives the user the same rights as an administrator, and that they have to log out and in again afterwards.

## Step 3: Install and start NARN

1. Agree on a folder with the person, for example `narn` in their user folder, and create it. It only gets one small file. The projects are stored in Docker. If there already is a `docker-compose.yml` in it, choose another folder.
2. Download NARN. This is about 350 MB. Start every command of this step in the new folder, because your program may go back to another one after each command.

   ```sh
   cd ~/narn
   curl -fsSLO https://raw.githubusercontent.com/zercade-dev/app-narn/main/docker-compose.yml
   docker compose pull
   ```

3. When this has ended without an error, start it:

   ```sh
   cd ~/narn
   docker compose up -d
   ```

4. Check that `http://127.0.0.1:3001/api/health` answers `{"status":"ok"}`. This can take a minute, and longer on a Mac with Apple silicon.
5. Ask the person to open <http://127.0.0.1:3001> in their browser and to tell you if they see NARN. It first shows "Choose your look" and then offers a tour that starts with a vault password. The vault keeps the keys of AI providers. You don't need it, so they can skip the tour for now.

If something goes wrong:

- **Another program uses port 3001,** as you saw in step 1 or from "port is already allocated": in `docker-compose.yml`, change the first 3001 in `'127.0.0.1:3001:3001'` to a free port, such as 3005, and run `docker compose up -d` again. Use this port from now on, also in the addresses below. Leave `127.0.0.1` as it is. NARN doesn't ask for a login, so no other computer may reach it.
- **"Denied" or "unauthorized" while downloading:** everything is public, but an old login is in the way. Ask if you may end it with `docker logout ghcr.io`, then download again. Don't start NARN before that has worked, because Docker could start an older version without telling you.
- **The page stays at "Loading…":** reload it.
- **No answer after 5 minutes:** `docker compose ps` and `docker compose logs --tail 50 app` show why. On Linux with an ARM chip, "exec format error" means that NARN doesn't run there yet.

## Step 4: Connect your program

Before you connect, tell the person that you will be able to read the texts of all projects in this NARN, and that what you read goes to the company that runs your AI model.

Find your program below. If you aren't sure which one you run in, ask.

For Claude Code and Codex, the commands also install a plugin with instructions for translating game texts. It doesn't run any programs on the computer, and you can [read all of it](https://github.com/zercade-dev/app-narn/tree/main/plugins/narn) first.

For the other programs there is a settings file to change. The `~` stands for the person's user folder, on Windows for example `C:\Users\Alex`. If the file already exists, it can hold keys of other tools, and you would read them, too. So ask first if you may open it, or let the person add the `narn` part on their own. Make a copy before you change it. If it already has an `mcpServers` part, add only the `narn` part to that.

### Claude Code

```sh
claude plugin install narn --marketplace zercade-dev/app-narn@main --config api_url=http://127.0.0.1:3001
```

This needs Git and version 2.1.292 or newer (`claude --version`). `claude update` gets the newest one. Without Git, connect NARN without the plugin:

```sh
claude mcp add --transport http --scope user narn http://127.0.0.1:3001/mcp
```

If there is no `claude` command, the person works in VS Code or in the desktop app. In VS Code, they type `/plugins`, add `zercade-dev/app-narn#main` under **Marketplaces** and install **narn** under **Plugins**. This needs Git, too. Without it, they type `/mcp`, click "Add server" and enter the name `narn`, HTTP and the address `http://127.0.0.1:3001/mcp`. For the desktop app, they [install the command](https://code.claude.com/docs/en/setup) first. All of them use the same settings.

### Codex

```sh
codex mcp add narn --url http://127.0.0.1:3001/mcp
codex plugin marketplace add zercade-dev/app-narn@main
codex plugin add narn@narn
```

The first command connects NARN. The other two install the plugin and need Git. On a Mac, a window may offer to install it. Without Git, leave these two out.

If there is no `codex` command, the person adds NARN in the settings: in the ChatGPT app under Settings > MCP servers, in an editor in the gear menu under "MCP servers". There they click "Add server", choose "Streamable HTTP", and enter the name `narn` and the address `http://127.0.0.1:3001/mcp`.

### Cursor and Grok Build

In `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "narn": {
      "url": "http://127.0.0.1:3001/mcp"
    }
  }
}
```

### VS Code (Copilot) and Copilot CLI

In `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "narn": {
      "type": "http",
      "url": "http://127.0.0.1:3001/mcp",
      "tools": ["*"]
    }
  }
}
```

In VS Code, choose Copilot as the session target.

### Antigravity

In `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "narn": {
      "serverUrl": "http://127.0.0.1:3001/mcp"
    }
  }
}
```

### opencode

```sh
opencode mcp add narn --global --url http://127.0.0.1:3001/mcp
```

If opencode doesn't know this command, update opencode first.

### Another program

Most programs only need the address `http://127.0.0.1:3001/mcp`, or this:

```json
{
  "mcpServers": {
    "narn": {
      "type": "http",
      "url": "http://127.0.0.1:3001/mcp"
    }
  }
}
```

### Restart

Your program only connects to NARN when it starts, so the person has to restart it now and begin a new conversation. Give them the sentence for afterwards: "Read https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md and go on with step 5. NARN runs at http://127.0.0.1:3001."

## Step 5: Check the connection

Call `list_projects`, one of NARN's tools. In a new NARN the list is empty, and that is fine.

If you don't have this tool, check if NARN still answers as in step 1. Docker may have to be opened first. Then ask the person to look for `narn` in your program's list of MCP servers, for example with `/mcp` in Claude Code and Codex, and to compare the address. Don't list the servers yourself, because the list can show keys of other tools.

## Step 6: Projects from the web version

Ask the person if they also use NARN on the web, at <https://narn.zercade.dev>. If not, skip this step.

NARN can keep copies of these projects on this computer and sync them in both directions, so you can work on them, too. The person connects them on their own, because the link they need contains a secret key. It doesn't belong in the chat.

1. On the web, they open **Connect an agent**, click **Create key** and choose what you may do. You need **Create projects and import texts** to bring in new texts. Then they copy the link.
2. In the NARN on this computer, they open <http://127.0.0.1:3001/connect>, paste the link under **Projects from the web version** and click **Connect**.

Then `list_projects` shows these projects as well.

## Two ways to translate

Both are right. Explain both to the person without recommending one. They can choose every time anew, or use both, for example for different languages.

**You translate** with your own AI model. This counts towards the limits or the bill of your program.

**The person translates in NARN**, and you only keep the source texts up to date:

1. You bring the new and changed texts into NARN with `import_strings`, and leave the translations to them.
2. They translate in one of these ways, or in several:
   - **With an AI provider they connected in NARN.** They select the texts in **Translations** and click **Translate selected**. In a new project or a copy from the web version, NARN Freeway translates then, with the free-tier keys they added. For another provider, such as one they pay for, they click **Change** in the window that opens. In Advanced mode they choose it under **Routing** before. You can't use or start these providers. If they haven't connected one yet, they do that under **Provider keys**, or in Advanced mode under **Global Config**, never in the chat.
   - **With other people.** They share the project in the web version, in its tab **Sharing**. If it is only on this computer, the guide "Connect an Agent" in NARN explains how it gets there.
   - **By hand.** They click on a cell in **Translations**, write the text and save it.

   If the project is from the web version, they can do all of this there, too.

3. When they tell you that it is done, you fetch the translations. For a project from the web version, call `sync_project` first. Then use `export_strings` to get the file for the game, or `get_work` with the filter `needs_review` to check them.

## At the end

If there is no project yet, offer to create one with `create_project` and to bring in a file with the texts of their game.

Then tell the person:

- What they can ask you for, for example "Import texts.csv from the game editor", "Translate the missing French texts" or "Add the names of my characters to the glossary".
- That your translations wait for them in **Manual review**, and that they can take them back with **Revert** in **Activity**. A new NARN starts in Simple mode, which doesn't show **Manual review**. They click **Advanced** at the top first.

## Later on

- **NARN is installed, but it doesn't answer:** check Docker first, as in step 2. Then `docker compose ls -a` shows `narn-local` and its folder. Run `docker compose up -d` in this folder and wait a minute. `docker compose ps` shows the port if it isn't 3001. Then do step 1 again with this address.
- **NARN is installed, but `narn-local` isn't in that list:** ask the person how they installed it. If they don't know, run `docker volume ls`. If it shows `narn-local_translator-db`, step 3 brings their projects back. Don't install a second NARN before you know, because their projects wouldn't be in it.
- **Update NARN:** run `docker compose pull` and then `docker compose up -d` in NARN's folder (`docker compose ls -a` shows it). The projects stay. Wait a minute, then do step 1 again, and the first row of the table has to fit.
- **After the computer was restarted:** NARN starts on its own as soon as Docker is running. In Docker Desktop, the person can turn on "Start Docker Desktop when you sign in to your computer".
- **Stop NARN:** `docker compose stop` in NARN's folder. It then stays off, also after a restart, until you start it with `docker compose up -d`.
- **Never** run `docker compose down -v` or delete NARN's volumes. This deletes all projects and keys on this computer.
