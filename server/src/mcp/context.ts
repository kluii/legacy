/**
 * MCP tool plumbing shared by every tool group: the per-request context, the
 * uniform {content,isError} result wrapper (tool failures come back as JSON,
 * never thrown across the wire), and board reachability/level guards.
 */
import type { PrismaClient } from '@prisma/client';
import { HttpError, httpError } from '../lib/errors.js';
import type { Actor } from '../plugins/auth.js';
import type { BoardAccess } from '../services/access.js';
import { listBoardsFor } from '../services/boards.js';

export interface McpContext {
  prisma: PrismaClient;
  userId: string;
  actor?: Actor;
}

export interface ToolContent {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export function ok(value: unknown): ToolContent {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

export function fail(err: unknown): ToolContent {
  if (err instanceof HttpError) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify({ error: err.code, hint: err.hint }) }],
    };
  }
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          error: 'internal_error',
          hint: 'unexpected tool failure; retry or check the board state',
        }),
      },
    ],
  };
}

export async function guarded(fn: () => Promise<unknown>): Promise<ToolContent> {
  try {
    return ok(await fn());
  } catch (err) {
    return fail(err);
  }
}

export async function reachableBoards(ctx: McpContext) {
  return listBoardsFor(ctx.prisma, { kind: 'key', user: { id: ctx.userId } });
}

export async function resolveBoard(ctx: McpContext, ref: string): Promise<BoardAccess> {
  const boards = await reachableBoards(ctx);
  const byId = boards.find((b) => b.id === ref);
  const byName = boards.filter((b) => b.name === ref);
  if (!byId && byName.length > 1) {
    throw httpError(
      409,
      'conflict',
      `several boards are named "${ref}"; pass the board id from list_boards instead`,
    );
  }
  const row = byId ?? byName[0];
  if (!row) {
    throw httpError(404, 'not_found', `board "${ref}" does not exist for this account; check list_boards`);
  }
  const board = await ctx.prisma.board.findUnique({ where: { id: row.id } });
  if (!board) throw httpError(404, 'not_found', `board "${ref}" does not exist; check list_boards`);
  return { board, level: row.role, userId: ctx.userId };
}

export function assertWritable(access: BoardAccess): void {
  if (access.board.archived_at) {
    throw httpError(403, 'forbidden', 'board is archived; restore it before making changes');
  }
  if (access.level === 'ro') {
    throw httpError(403, 'forbidden', 'this board connection is read-only; ask the creator for write access');
  }
}

export function assertOwner(access: BoardAccess): void {
  if (access.board.owner_id !== access.userId) {
    throw httpError(403, 'forbidden', 'this tool is restricted to the board creator');
  }
}
