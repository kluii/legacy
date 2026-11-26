import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod/v4';
import { kluiImportBodySchema, trelloImportBodySchema } from '../contracts/imports.js';
import { baseUrl } from '../lib/base-url.js';
import { httpError } from '../lib/errors.js';
import { accountUser } from './me.js';
import { schemaFor } from './schema.js';
import { importKluiBoard, importTrelloBoard, previewTrelloBoard } from '../services/imports/index.js';

const IMPORT_AUTH_HINT = 'imports create boards owned by the caller; sign in';
const BODY_LIMIT = 5_000_000;

/** Imports are account operations: sessions and account keys only. */
async function importOwnerId(app: FastifyInstance, req: FastifyRequest): Promise<string> {
  const credential = req.credential;
  if (!credential || (credential.kind !== 'session' && credential.kind !== 'key') || !credential.user) {
    throw httpError(401, 'invalid_credential', IMPORT_AUTH_HINT);
  }
  const user = await accountUser(req, app.prisma);
  return user.id;
}

export function registerImportRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/boards/import/klui',
    { schema: schemaFor('POST', '/api/v1/boards/import/klui'), bodyLimit: BODY_LIMIT },
    async (req, reply) => {
      const ownerId = await importOwnerId(app, req);
      const body = req.body as z.infer<typeof kluiImportBodySchema>;
      const result = await importKluiBoard(app.prisma, ownerId, body, baseUrl(req));
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/api/v1/boards/import/trello/preview',
    { schema: schemaFor('POST', '/api/v1/boards/import/trello/preview'), bodyLimit: BODY_LIMIT },
    async (req) => {
      await importOwnerId(app, req);
      const body = req.body as z.infer<typeof trelloImportBodySchema>;
      const report = previewTrelloBoard(body.data, body.board_name);
      return { ...report, report, counts: report.counts };
    },
  );

  app.post(
    '/api/v1/boards/import/trello',
    { schema: schemaFor('POST', '/api/v1/boards/import/trello'), bodyLimit: BODY_LIMIT },
    async (req, reply) => {
      const ownerId = await importOwnerId(app, req);
      const body = req.body as z.infer<typeof trelloImportBodySchema>;
      const result = await importTrelloBoard(app.prisma, ownerId, body.data, body.board_name, baseUrl(req));
      return reply.code(201).send(result);
    },
  );
}
