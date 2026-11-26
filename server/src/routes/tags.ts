import type { FastifyInstance } from 'fastify';
import type { z } from 'zod/v4';
import { tagBoardParamsSchema, tagPaletteBodySchema } from '../contracts/tags.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';
import { boardTagPalette, upsertTagPalette } from '../services/tags.js';
import { boardAccess } from './columns.js';
import { schemaFor } from './schema.js';

export function registerTagRoutes(app: FastifyInstance): void {
  app.get('/api/v1/boards/:id/tags', { schema: schemaFor('GET', '/api/v1/boards/:id/tags') }, async (req) => {
    const { id } = req.params as z.infer<typeof tagBoardParamsSchema>;
    await boardAccess(app, req, id, 'ro');
    return boardTagPalette(app.prisma, id);
  });

  app.put('/api/v1/boards/:id/tags', { schema: schemaFor('PUT', '/api/v1/boards/:id/tags') }, async (req) => {
    const { id } = req.params as z.infer<typeof tagBoardParamsSchema>;
    const access = await boardAccess(app, req, id, 'creator', true);
    const body = req.body as z.infer<typeof tagPaletteBodySchema>;
    const palette = await upsertTagPalette(app.prisma, access.board, body);
    await bus.publish(id, 'board.updated', { tag_colors: palette }, true, credentialActor(req));
    return palette;
  });
}
