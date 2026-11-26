import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import {
  boardIdParamsSchema,
  createBoardBodySchema,
  metaBodySchema,
  restoreBodySchema,
} from '../contracts/boards.js';
import { baseUrl } from '../lib/base-url.js';
import { httpError } from '../lib/errors.js';
import { boardDetailView, boardWithArchive } from '../lib/serialize.js';
import { shareUrl } from './share.js';
import { accountUser } from './me.js';
import { schemaFor } from './schema.js';
import { applyAccessToRequest, assertLevel, assertWritable, resolveBoardAccess } from '../services/access.js';
import { createBoard, listBoardsFor, updateBoardMeta } from '../services/boards.js';
import { boardAccess } from './columns.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';
import { boardState } from '../services/state.js';
import { archiveBoard, purgeBoard, restoreBoard } from '../services/lifecycle.js';

export function registerBoardRoutes(app: FastifyInstance): void {
  app.get('/api/v1/boards', { schema: schemaFor('GET', '/api/v1/boards') }, async (req) => {
    const credential = req.credential;
    if (!credential) {
      throw httpError(
        401,
        'invalid_credential',
        "missing credential; send 'Authorization: Bearer <account key or share token>' or sign in with the klui_session cookie",
      );
    }
    if (credential.level) req.credential!.level = credential.level;
    return listBoardsFor(app.prisma, credential);
  });

  app.post('/api/v1/boards', { schema: schemaFor('POST', '/api/v1/boards') }, async (req, reply) => {
    const user = await accountUser(req, app.prisma);
    const body = req.body as z.infer<typeof createBoardBodySchema>;
    const board = await createBoard(app.prisma, user.id, body);
    return reply
      .code(201)
      .send(boardDetailView(board, shareUrl(board.id, board.share_version, baseUrl(req))));
  });

  app.get(
    '/api/v1/boards/:id/state',
    { schema: schemaFor('GET', '/api/v1/boards/:id/state') },
    async (req) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const access = await boardAccess(app, req, id, 'ro');
      return boardState(app.prisma, access);
    },
  );

  app.post(
    '/api/v1/boards/:id/archive',
    { schema: schemaFor('POST', '/api/v1/boards/:id/archive') },
    async (req) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      applyAccessToRequest(req, access);
      const board = await archiveBoard(app.prisma, access.board, new Date(), credentialActor(req));
      return boardWithArchive(board);
    },
  );

  app.post(
    '/api/v1/boards/:id/restore',
    {
      schema: {
        params: boardIdParamsSchema,
        body: restoreBodySchema.nullish(),
        tags: ['boards'],
        summary: 'Restore an archived board',
      },
    },
    async (req) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      applyAccessToRequest(req, access);
      const body = (req.body ?? {}) as z.infer<typeof restoreBodySchema>;
      const board = await restoreBoard(app.prisma, access.board, body, new Date(), credentialActor(req));
      return boardWithArchive(board);
    },
  );

  app.delete('/api/v1/boards/:id', { schema: schemaFor('DELETE', '/api/v1/boards/:id') }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    const access = await resolveBoardAccess(app.prisma, req.credential, id);
    assertLevel(access, 'creator');
    applyAccessToRequest(req, access);
    await purgeBoard(app.prisma, id, credentialActor(req));
    return { deleted: true, id };
  });

  app.put('/api/v1/boards/:id/meta', { schema: schemaFor('PUT', '/api/v1/boards/:id/meta') }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    const access = await resolveBoardAccess(app.prisma, req.credential, id);
    assertLevel(access, 'creator');
    assertWritable(access);
    applyAccessToRequest(req, access);
    const body = (req.body ?? {}) as z.infer<typeof metaBodySchema>;
    const board = await updateBoardMeta(app.prisma, access.board, body);
    await bus.publish(id, 'board.updated', { board: boardWithArchive(board) }, true, credentialActor(req));
    return boardWithArchive(board);
  });
}
