import { z } from 'zod/v4';
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { httpError } from '../lib/errors.js';
import { listBoardsFor } from '../services/boards.js';
import { boardState } from '../services/state.js';
import { exportMarkdown } from '../services/export.js';
import { resolveBoard, type McpContext } from './context.js';

export function registerResources(server: McpServer, ctx: McpContext): void {
  server.registerResource(
    'boards',
    'klui://boards',
    {
      title: 'Reachable boards',
      description: 'JSON list of boards this account can reach',
      mimeType: 'application/json',
    },
    async (uri) => {
      const boards = await listBoardsFor(ctx.prisma, { kind: 'key', user: { id: ctx.userId } });
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(boards) }] };
    },
  );

  server.registerResource(
    'board_state',
    new ResourceTemplate('klui://boards/{id}/state', { list: undefined }),
    {
      title: 'Board state',
      description: 'Full board payload (columns, cards, members, archive info)',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const id = String(variables.id);
      const access = await resolveBoard(ctx, id);
      const state = await boardState(ctx.prisma, access);
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(state) }] };
    },
  );

  server.registerResource(
    'board_export_md',
    new ResourceTemplate('klui://boards/{id}/export.md', { list: undefined }),
    {
      title: 'Board markdown export',
      description: 'Markdown export per docs/01 §4.6',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const id = String(variables.id);
      const access = await resolveBoard(ctx, id);
      const markdown = await exportMarkdown(ctx.prisma, access);
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: markdown }] };
    },
  );
}

export function registerPrompts(server: McpServer, ctx: McpContext): void {
  server.registerPrompt(
    'summarize_board',
    {
      title: 'Summarize board',
      description: 'Status summary per member and per column, plus the next moves.',
      argsSchema: { board: z.string().describe('board name or id') },
    },
    async ({ board }) => {
      const access = await resolveBoard(ctx, board);
      if (!access) throw httpError(404, 'not_found', 'board not found; check list_boards');
      const state = await boardState(ctx.prisma, access);
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Summarize this Klui board per member and per column, then list the next moves.\n\n${JSON.stringify(state)}`,
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'seed_from_plan',
    {
      title: 'Seed board from plan',
      description:
        'Instructions for an agent holding a plan/spec: emit a create_card batch with column mapping, short imperative titles, tags when obvious, a due date when the plan gives one, assignee when a member name is mentioned.',
      argsSchema: { board: z.string().describe('board name or id') },
    },
    async ({ board }) => {
      const access = await resolveBoard(ctx, board);
      const columns = await ctx.prisma.column.findMany({
        where: { board_id: access.board.id },
        orderBy: { position: 'asc' },
      });
      const members = await ctx.prisma.memberName.findMany({
        where: { board_id: access.board.id },
        orderBy: { position: 'asc' },
      });
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `You are seeding the Klui board "${access.board.name}".`,
                `Columns (name or id): ${columns.map((c) => c.name).join(' / ')}.`,
                `Member names (the only valid assignees): ${members.map((m) => m.name).join(', ') || '(none)'}.`,
                'Read the plan/spec below and call create_card once per actionable item.',
                'Rules: short imperative titles; tags (max 8) when obvious; due_at YYYY-MM-DD when the plan gives a deadline; assignee only when a member name is mentioned; map work to the most meaningful column.',
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
