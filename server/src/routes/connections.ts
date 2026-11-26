import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Connection, User } from '@prisma/client';
import { z } from 'zod/v4';
import {
  connectionParamsSchema,
  connectionUpdateBodySchema,
  shareIdParamsSchema,
} from '../contracts/share.js';
import { httpError } from '../lib/errors.js';
import { schemaFor } from './schema.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';
import { applyAccessToRequest, assertLevel, assertWritable, resolveBoardAccess } from '../services/access.js';
import {
  changeConnectionLevel,
  connectLoggedUser,
  listConnections,
  revokeConnection,
} from '../services/connections.js';

type ConnectionWithUser = Connection & { user: User };

function connectionView(connection: ConnectionWithUser) {
  return {
    user_id: connection.user_id,
    username: connection.user.username,
    level: connection.level,
    created_at: connection.created_at.toISOString(),
  };
}

async function creatorAccess(app: FastifyInstance, req: FastifyRequest, id: string) {
  const access = await resolveBoardAccess(app.prisma, req.credential, id);
  assertLevel(access, 'creator');
  applyAccessToRequest(req, access);
  return access;
}

export function registerConnectionRoutes(app: FastifyInstance): void {
  app.get(
    '/api/v1/boards/:id/connections',
    { schema: schemaFor('GET', '/api/v1/boards/:id/connections') },
    async (req) => {
      const { id } = req.params as z.infer<typeof shareIdParamsSchema>;
      await creatorAccess(app, req, id);
      const connections = await listConnections(app.prisma, id);
      return connections.map(connectionView);
    },
  );

  app.put(
    '/api/v1/boards/:id/connections/:user_id',
    {
      schema: {
        params: connectionParamsSchema,
        body: connectionUpdateBodySchema,
        tags: ['share'],
        summary: 'Change a connection level',
      },
    },
    async (req) => {
      const { id, user_id } = req.params as z.infer<typeof connectionParamsSchema>;
      const access = await creatorAccess(app, req, id);
      assertWritable(access);
      const body = req.body as z.infer<typeof connectionUpdateBodySchema>;
      const connection = await changeConnectionLevel(app.prisma, id, user_id, body.level);
      await bus.publish(id, 'board.updated', { connection_changed: true }, true, credentialActor(req));
      return connectionView(connection);
    },
  );

  app.delete(
    '/api/v1/boards/:id/connections/:user_id',
    { schema: schemaFor('DELETE', '/api/v1/boards/:id/connections/:user_id') },
    async (req) => {
      const { id, user_id } = req.params as z.infer<typeof connectionParamsSchema>;
      const access = await creatorAccess(app, req, id);
      assertWritable(access);
      await revokeConnection(app.prisma, id, user_id);
      await bus.publish(id, 'board.updated', { connection_changed: true }, true, credentialActor(req));
      return { revoked: true, user_id };
    },
  );

  // Plan T3 auto-connect hook. Missing from docs/03 (reported as a contract deviation).
  // The board SPA sends its current share token AND the signed-in session cookie; both are
  // required so a guessed board id or a stale/revoked link cannot re-create a connection.
  app.post(
    '/api/v1/boards/:id/links/open',
    {
      schema: {
        params: shareIdParamsSchema,
        tags: ['share'],
        summary: 'Connect the logged-in opener to a board',
      },
    },
    async (req) => {
      const { id } = req.params as z.infer<typeof shareIdParamsSchema>;
      const credential = req.credential;
      if (!credential) {
        throw httpError(
          401,
          'invalid_credential',
          'open the board through its /b/<share token> link to connect it',
        );
      }
      if (credential.kind !== 'share' || credential.boardId !== id) {
        throw httpError(
          403,
          'forbidden',
          'this board id was not presented through its current share link; reopen the /b/<token> URL',
        );
      }
      if (!credential.user?.id) {
        throw httpError(
          401,
          'invalid_credential',
          'sign in with the klui_session cookie to connect this board to your account',
        );
      }
      const board = await app.prisma.board.findUnique({ where: { id } });
      if (!board) throw httpError(404, 'not_found', 'board does not exist or was purged');
      if (board.archived_at) {
        throw httpError(403, 'forbidden', 'board is archived; restore it before connecting accounts');
      }
      const connection = await connectLoggedUser(app.prisma, credential.user.id, board);
      return {
        connected: true,
        board_id: board.id,
        level: connection ? connection.level : 'creator',
      };
    },
  );
}
