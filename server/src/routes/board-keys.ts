import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import { boardIdParamsSchema, boardKeyParamsSchema, boardKeyBodySchema } from '../contracts/boards.js';
import { schemaFor } from './schema.js';
import { applyAccessToRequest, assertLevel, assertWritable, resolveBoardAccess } from '../services/access.js';
import { accountUser } from './me.js';
import { boardKeyView, issueBoardKey, listBoardKeys, revokeBoardKey } from '../services/board-keys.js';

export function registerBoardKeyRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/boards/:id/keys',
    { schema: schemaFor('POST', '/api/v1/boards/:id/keys') },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const user = await accountUser(req, app.prisma); // klub_ tokens never mint keys
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      assertWritable(access);
      applyAccessToRequest(req, access);
      const body = req.body as z.infer<typeof boardKeyBodySchema>;
      const issued = await issueBoardKey(app.prisma, id, user.id, body);
      return reply.code(201).send({ key: issued.plaintext, ...boardKeyView(issued.row) });
    },
  );

  app.get('/api/v1/boards/:id/keys', { schema: schemaFor('GET', '/api/v1/boards/:id/keys') }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    await accountUser(req, app.prisma);
    const access = await resolveBoardAccess(app.prisma, req.credential, id);
    assertLevel(access, 'creator');
    applyAccessToRequest(req, access);
    return listBoardKeys(app.prisma, id);
  });

  app.delete(
    '/api/v1/boards/:id/keys/:key_id',
    { schema: schemaFor('DELETE', '/api/v1/boards/:id/keys/:key_id') },
    async (req) => {
      const { id, key_id } = req.params as z.infer<typeof boardKeyParamsSchema>;
      await accountUser(req, app.prisma);
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      applyAccessToRequest(req, access);
      return revokeBoardKey(app.prisma, id, key_id);
    },
  );
}
