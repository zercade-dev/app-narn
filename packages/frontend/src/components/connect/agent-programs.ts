/** Something to paste. `say` is the text above it, by its name under `setup`. */
export interface SetupStep {
  say: string;
  text: string;
  file?: string;
}

export interface AgentProgram {
  id: string;
  /** Missing when it isn't the name of a program. */
  name?: string;
  steps: SetupStep[];
  /** The texts below the steps, by name like `say`. */
  hints?: string[];
}

const mcpServers = (narn: object): string => JSON.stringify({ mcpServers: { narn } }, null, 2);

/**
 * How to connect each program. The key only ever goes into the settings in the
 * person's home folder, never into a file of a project, which other people could
 * get to see. The commands have to work in bash and in PowerShell.
 */
export function agentPrograms(origin: string, key: string): AgentProgram[] {
  const url = `${origin}/mcp`;
  const bearer = `Bearer ${key}`;
  const headers = { Authorization: bearer };
  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      steps: [
        {
          say: 'run',
          text: `claude plugin install narn --marketplace zercade-dev/app-narn@main --config api_url=${origin} --config api_key=${key}`,
        },
      ],
      hints: ['claudeCode'],
    },
    {
      id: 'codex',
      name: 'Codex',
      // Its command takes a key only from an environment variable.
      steps: [
        {
          say: 'endOfFile',
          file: '~/.codex/config.toml',
          text: `[mcp_servers.narn]\nurl = "${url}"\nhttp_headers = { "Authorization" = "${bearer}" }`,
        },
      ],
      hints: ['home', 'codex'],
    },
    {
      id: 'cursor',
      name: 'Cursor / Grok Build',
      steps: [{ say: 'file', file: '~/.cursor/mcp.json', text: mcpServers({ url, headers }) }],
      hints: ['merge', 'home'],
    },
    {
      id: 'copilot',
      name: 'VS Code (Copilot)',
      steps: [
        {
          say: 'file',
          file: '~/.copilot/mcp-config.json',
          text: mcpServers({ type: 'http', url, headers, tools: ['*'] }),
        },
      ],
      hints: ['merge', 'home', 'copilot'],
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      steps: [
        {
          say: 'file',
          file: '~/.gemini/config/mcp_config.json',
          text: mcpServers({ serverUrl: url, headers }),
        },
      ],
      hints: ['merge', 'home', 'antigravity'],
    },
    {
      id: 'opencode',
      name: 'opencode',
      // Without --global it writes into the project.
      steps: [
        {
          say: 'run',
          text: `opencode mcp add narn --global --url ${url} --header "Authorization=${bearer}"`,
        },
      ],
      hints: ['opencode'],
    },
    {
      id: 'other',
      steps: [
        { say: 'address', text: url },
        { say: 'header', text: `Authorization: ${bearer}` },
        { say: 'json', text: mcpServers({ type: 'http', url, headers }) },
      ],
      hints: ['merge', 'userFolder'],
    },
  ];
}
