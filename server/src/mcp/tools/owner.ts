/** Owner-gated tools: archive_board, restore_board, set_share_mode. delete_board is deliberately absent (round-3 ruling). */
import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { httpError } from '../../lib/errors.js';
import { boardWithArchive } from '../../lib/serialize.js';
import { bus } from '../../realtime/bus.js';
import { archiveBoard, restoreBoard } from '../../services/lifecycle.js';
import { setShare } from '../../routes/share.js';
import { assertOwner, guarded, resolveBoard, type McpContext } from '../context.js';

export function registerOwnerTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'archive_board',
    {
      description:
        'Owner only: archive the board now. Archived boards are read-only and purge 30 days later.',
      inputSchema: { board: z.string().describe('board name or id') },
    },
    ({ board }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertOwner(access);
        return boardWithArchive(await archiveBoard(ctx.prisma, access.board, new Date(), ctx.actor));
      }),
  );

  server.registerTool(
    'restore_board',
    {
      description: 'Owner only: restore an archived board to ACTIVE and re-pick its archive-after preset.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        archive_after_days: z
          .union([z.literal(10), z.literal(20), z.literal(30)])
          .nullable()
          .optional(),
        archive_on: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
      },
    },
    ({ board, archive_after_days, archive_on }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertOwner(access);
        return boardWithArchive(
          await restoreBoard(
            ctx.prisma,
            access.board,
            { archive_after_days, archive_on },
            new Date(),
            ctx.actor,
          ),
        );
      }),
  );

  server.registerTool(
    'set_share_mode',
    {
      description:
        'Owner only: set the share link mode live (ro | rw). Regenerate the link separately in board settings.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        mode: z.enum(['ro', 'rw']),
      },
    },
    ({ board, mode }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertOwner(access);
        if (access.board.archived_at)
          throw httpError(403, 'forbidden', 'board is archived; restore it before changing sharing');
        const share = await setShare(ctx.prisma, access.board.id, { mode });
        await bus.publish(
          access.board.id,
          'board.updated',
          { mode: share.mode, share_version: share.share_version },
          true,
          ctx.actor,
        );
        return { mode: share.mode, share_version: share.share_version };
      }),
  );
}
