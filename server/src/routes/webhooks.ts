import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod/v4';
import { boardIdParamsSchema, webhookBodySchema } from '../contracts/boards.js';
import { schemaFor } from './schema.js';
import { applyAccessToRequest, assertLevel, assertWritable, resolveBoardAccess } from '../services/access.js';
import { invalidateWebhookCache, validateWebhookUrl, webhookView } from '../services/webhooks.js';

const PATH = '/api/v1/boards/:id/webhook';

async function creatorAccess(app: FastifyInstance, req: FastifyRequest, boardId: string) {
  const access = await resolveBoardAccess(app.prisma, req.credential, boardId);
  assertLevel(access, 'creator');
  applyAccessToRequest(req, access);
  return access;
}

export function registerWebhookRoutes(app: FastifyInstance): void {
  app.put(PATH, { schema: schemaFor('PUT', PATH) }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    const access = await creatorAccess(app, req, id);
    assertWritable(access);
    const { url } = req.body as z.infer<typeof webhookBodySchema>;
    const targetUrl = validateWebhookUrl(url);
    const row = await app.prisma.boardWebhook.upsert({
      where: { board_id: id },
      create: { board_id: id, url: targetUrl },
      update: { url: targetUrl },
    });
    invalidateWebhookCache(id);
    return webhookView(row);
  });

  app.get(PATH, { schema: schemaFor('GET', PATH) }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    await creatorAccess(app, req, id);
    const row = await app.prisma.boardWebhook.findUnique({ where: { board_id: id } });
    return row ? webhookView(row) : { webhook: null };
  });

  app.delete(PATH, { schema: schemaFor('DELETE', PATH) }, async (req) => {
    const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
    const access = await creatorAccess(app, req, id);
    assertWritable(access);
    await app.prisma.boardWebhook.deleteMany({ where: { board_id: id } });
    invalidateWebhookCache(id);
    return { revoked: true as const };
  });
}
