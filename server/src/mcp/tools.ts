/**
 * MCP tool surface (18 tools; delete_board deliberately absent — round-3
 * safety boundary). Registration only; handlers live in mcp/tools/*.ts, shared
 * plumbing in mcp/context.ts.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from './context.js';
import { registerBoardTools } from './tools/boards.js';
import { registerCardTools } from './tools/cards.js';
import { registerCommentTools } from './tools/comments.js';
import { registerColumnTools } from './tools/columns.js';
import { registerOwnerTools } from './tools/owner.js';

export type { McpContext } from './context.js';
export { resolveBoard } from './context.js';

export function registerTools(server: McpServer, ctx: McpContext): void {
  registerBoardTools(server, ctx);
  registerCardTools(server, ctx);
  registerCommentTools(server, ctx);
  registerColumnTools(server, ctx);
  registerOwnerTools(server, ctx);
}
