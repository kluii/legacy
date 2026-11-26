/** Column tools: add_column, rename_column, delete_column (last-column guarded in the service). */
import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { columnView } from '../../lib/serialize.js';
import { bus } from '../../realtime/bus.js';
import { createColumn, deleteColumn, updateColumn } from '../../services/columns.js';
import { resolveColumn } from '../../services/cards/index.js';
import { assertWritable, guarded, resolveBoard, type McpContext } from '../context.js';

export function registerColumnTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'add_column',
    {
      description: 'Add a column (rw). Column names are unique per board.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        name: z.string().min(1).max(64),
        position: z.number().int().min(0).optional().describe('0-based index; default end'),
      },
    },
    ({ board, name, position }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const column = await createColumn(ctx.prisma, access.board.id, { name, position });
        await bus.publish(access.board.id, 'column.created', { column: columnView(column) }, true, ctx.actor);
        return columnView(column);
      }),
  );

  server.registerTool(
    'rename_column',
    {
      description: 'Rename a column (rw) by name or id. Names stay unique per board (duplicate → conflict).',
      inputSchema: {
        board: z.string().describe('board name or id'),
        column: z.string().describe('column name or id'),
        name: z.string().min(1).max(64),
      },
    },
    ({ board, column, name }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const target = await resolveColumn(ctx.prisma, access.board.id, column);
        const updated = await updateColumn(ctx.prisma, access.board.id, target.id, { name });
        await bus.publish(
          access.board.id,
          'column.updated',
          { column: columnView(updated) },
          true,
          ctx.actor,
        );
        return columnView(updated);
      }),
  );

  server.registerTool(
    'delete_column',
    {
      description:
        "Delete a column and its cards (rw) by name or id. The board's last column is refused with conflict.",
      inputSchema: {
        board: z.string().describe('board name or id'),
        column: z.string().describe('column name or id'),
      },
    },
    ({ board, column }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const target = await resolveColumn(ctx.prisma, access.board.id, column);
        await deleteColumn(ctx.prisma, access.board.id, target.id);
        await bus.publish(access.board.id, 'column.deleted', { id: target.id }, true, ctx.actor);
        return { deleted: true, id: target.id };
      }),
  );
}
