/** Board-level tools: list_boards, create_board, get_board, list_members. */
import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { httpError } from '../../lib/errors.js';
import { boardDetailView, memberView } from '../../lib/serialize.js';
import { shareUrl } from '../../lib/share-url.js';
import { createBoard } from '../../services/boards.js';
import { boardState } from '../../services/state.js';
import { guarded, reachableBoards, resolveBoard, type McpContext } from '../context.js';

export function registerBoardTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'list_boards',
    {
      description:
        'List every board this account can reach: {id, name, role: creator|rw|ro, archived?}. Call this first; all board-scoped tools take a board name or id from here.',
      inputSchema: {},
    },
    () => guarded(() => reachableBoards(ctx)),
  );

  server.registerTool(
    'create_board',
    {
      description:
        "Create a board owned by the key's account (no board needed to call it). Seeds columns from template: classic = To Do / In Progress / Done (default), review = To Do / In Progress / Review / Done plus a 'review' tag, blank = empty board with no columns. Returns the board detail with columns and member names.",
      inputSchema: {
        name: z.string().min(1).max(120),
        members: z.array(z.string().min(1).max(64)).min(1).max(200).describe('assignee names for this board'),
        archive_after_days: z
          .union([z.literal(10), z.literal(20), z.literal(30)])
          .nullable()
          .optional(),
        archive_on: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        template: z
          .enum(['classic', 'review', 'blank'])
          .optional()
          .describe(
            'column preset: classic (default), review (+ Review column + review tag), blank (empty board)',
          ),
      },
    },
    ({ name, members, archive_after_days, archive_on, template }) =>
      guarded(async () => {
        if (archive_after_days != null && archive_on != null) {
          throw httpError(400, 'bad_request', 'set archive_after_days OR archive_on, not both');
        }
        const board = await createBoard(ctx.prisma, ctx.userId, {
          name,
          members,
          archive_after_days,
          archive_on,
          template,
        });
        return boardDetailView(board, shareUrl(board.id, board.share_version));
      }),
  );

  server.registerTool(
    'get_board',
    {
      description:
        'Read a board fully (columns, cards, member names, archive info) in one call. Read before acting. Unknown board → not_found; check list_boards.',
      inputSchema: { board: z.string().describe('board name or id from list_boards') },
    },
    ({ board }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        return boardState(ctx.prisma, access);
      }),
  );

  server.registerTool(
    'list_members',
    {
      description: "The board's member names — the ONLY valid assignee values.",
      inputSchema: { board: z.string().describe('board name or id') },
    },
    ({ board }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        const members = await ctx.prisma.memberName.findMany({
          where: { board_id: access.board.id },
          orderBy: { position: 'asc' },
        });
        return members.map(memberView);
      }),
  );
}
