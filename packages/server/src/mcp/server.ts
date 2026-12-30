import { McpServer } from '@modelcontextprotocol/server';
import type { AgentContext } from './agent.js';
import { INSTRUCTIONS } from './instructions.js';
import { TOOLS } from './tools/index.js';

/** The server as one agent sees it. Built anew for every request. */
export function buildMcpServer(agent: AgentContext): McpServer {
  const server = new McpServer(
    { name: 'narn', title: 'NARN', version: '1.0.0' },
    { instructions: INSTRUCTIONS, capabilities: { tools: { listChanged: false } } },
  );
  for (const tool of TOOLS) tool.addTo(server, agent);
  return server;
}
