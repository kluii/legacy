import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod/v4';
import {
  boardIdParamsSchema,
  columnIdParamsSchema,
  createColumnBodySchema,
  patchColumnBodySchema,
} from '../contracts/content.js';
import { columnView } from '../lib/serialize.js';
import { httpError } from '../lib/errors.js';
import { schemaFor } from './schema.js';
import {
  applyAccessToRequest,
  assertLevel,
  assertWritable,
  resolveBoardAccess,
  type BoardAccess,
} from '../services/access.js';
import { createColumn, deleteColumn, updateColumn } from '../services/columns.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';

export async function boardAccess(
  app: FastifyInstance,
  req: FastifyRequest,
  boardId: string,
  need: 'ro' | 'rw' | 'creator',
  write = false,
): Promise<BoardAccess> {
  const access = await resolveBoardAccess(app.prisma, req.credential, boardId);
  assertLevel(access, need);
  if (write) assertWritable(access);
  applyAccessToRequest(req, access);
  return access;
}

export async function columnAccess(
  app: FastifyInstance,
  req: FastifyRequest,
  columnId: string,
  write = false,
): Promise<{ access: BoardAccess; column: { id: string; board_id: string } }> {
  const column = await app.prisma.column.findUnique({ where: { id: columnId } });
  if (!column) throw httpError(404, 'not_found', 'column does not exist; reload GET /boards/:id/state');
  const access = await boardAccess(app, req, column.board_id, 'rw', write);
  return { access, column };
}

export function registerColumnRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/boards/:id/columns',
    { schema: schemaFor('POST', '/api/v1/boards/:id/columns') },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      await boardAccess(app, req, id, 'rw', true);
      const body = req.body as z.infer<typeof createColumnBodySchema>;
      const column = await createColumn(app.prisma, id, body);
      await bus.publish(id, 'column.created', { column: columnView(column) }, true, credentialActor(req));
      return reply.code(201).send(columnView(column));
    },
  );

  app.patch(
    '/api/v1/columns/:column_id',
    { schema: schemaFor('PATCH', '/api/v1/columns/:column_id') },
    async (req) => {
      const { column_id } = req.params as z.infer<typeof columnIdParamsSchema>;
      const { access, column } = await columnAccess(app, req, column_id, true);
      const body = req.body as z.infer<typeof patchColumnBodySchema>;
      const updated = await updateColumn(app.prisma, access.board.id, column.id, body);
      await bus.publish(
        access.board.id,
        'column.updated',
        { column: columnView(updated) },
        true,
        credentialActor(req),
      );
      return columnView(updated);
    },
  );

  app.delete(
    '/api/v1/columns/:column_id',
    { schema: schemaFor('DELETE', '/api/v1/columns/:column_id') },
    async (req) => {
      const { column_id } = req.params as z.infer<typeof columnIdParamsSchema>;
      const { access, column } = await columnAccess(app, req, column_id, true);
      await deleteColumn(app.prisma, access.board.id, column.id);
      await bus.publish(access.board.id, 'column.deleted', { id: column.id }, true, credentialActor(req));
      return { deleted: true, id: column.id };
    },
  );
}
