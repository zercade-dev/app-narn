import { McpServer } from '@modelcontextprotocol/server';
import type { AgentContext } from './agent.js';
import { instructionsFor } from './instructions.js';
import { mayUse } from './tool.js';
import { TOOLS } from './tools/index.js';

/** The server as one key sees it. Built anew for every request. */
export function buildMcpServer(agent: AgentContext): McpServer {
  const server = new McpServer(
    { name: 'narn', title: 'NARN', version: '1.0.0' },
    {
      instructions: instructionsFor(agent),
      capabilities: { tools: { listChanged: false } },
    },
  );
  for (const tool of TOOLS) if (mayUse(tool, agent)) tool.addTo(server, agent);
  return server;
}
