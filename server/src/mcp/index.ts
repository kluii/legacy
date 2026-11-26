import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from './tools.js';
import { registerTools } from './tools.js';
import { registerPrompts, registerResources } from './prompts.js';

export function buildMcpServer(ctx: McpContext): McpServer {
  const server = new McpServer({ name: 'klui', version: '0.1.0' });
  registerTools(server, ctx);
  registerResources(server, ctx);
  registerPrompts(server, ctx);
  return server;
}
