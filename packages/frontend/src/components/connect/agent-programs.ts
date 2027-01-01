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

/** Tells an agent how to install NARN and connect itself to it. */
export const SETUP_FILE =
  'https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md';

const PLUGIN = 'zercade-dev/app-narn@main';

const mcpServers = (narn: object): string => JSON.stringify({ mcpServers: { narn } }, null, 2);

/**
 * How to connect each program to the NARN at this address, for every project the person
 * works on with it. The commands have to work in bash and in PowerShell.
 */
export function agentPrograms(origin: string): AgentProgram[] {
  const url = `${origin}/mcp`;
  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      steps: [
        {
          say: 'run',
          text: `claude plugin install narn --marketplace ${PLUGIN} --config api_url=${origin}`,
        },
      ],
      hints: ['claudeCode'],
    },
    {
      id: 'codex',
      name: 'Codex',
      steps: [
        {
          say: 'run',
          text: [
            `codex mcp add narn --url ${url}`,
            `codex plugin marketplace add ${PLUGIN}`,
            'codex plugin add narn@narn',
          ].join('\n'),
        },
      ],
      hints: ['codex'],
    },
    {
      id: 'cursor',
      name: 'Cursor / Grok Build',
      steps: [{ say: 'file', file: '~/.cursor/mcp.json', text: mcpServers({ url }) }],
      hints: ['merge', 'home'],
    },
    {
      id: 'copilot',
      name: 'VS Code (Copilot)',
      steps: [
        {
          say: 'file',
          file: '~/.copilot/mcp-config.json',
          text: mcpServers({ type: 'http', url, tools: ['*'] }),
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
          text: mcpServers({ serverUrl: url }),
        },
      ],
      hints: ['merge', 'home', 'antigravity'],
    },
    {
      id: 'opencode',
      name: 'opencode',
      // Without --global it writes into the project.
      steps: [{ say: 'run', text: `opencode mcp add narn --global --url ${url}` }],
      hints: ['opencode'],
    },
    {
      id: 'other',
      steps: [
        { say: 'address', text: url },
        { say: 'json', text: mcpServers({ type: 'http', url }) },
      ],
      hints: ['merge'],
    },
  ];
}
