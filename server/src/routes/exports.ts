import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import { boardIdParamsSchema } from '../contracts/exports.js';
import { exportMarkdown, serializeBoardExport } from '../services/export.js';
import { boardAccess } from './columns.js';
import { schemaFor } from './schema.js';

export function registerExportRoutes(app: FastifyInstance): void {
  app.get(
    '/api/v1/boards/:id/export.md',
    { schema: schemaFor('GET', '/api/v1/boards/:id/export.md') },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const access = await boardAccess(app, req, id, 'ro');
      const markdown = await exportMarkdown(app.prisma, access);
      return reply.type('text/markdown; charset=utf-8').send(markdown);
    },
  );

  app.get(
    '/api/v1/boards/:id/export.json',
    { schema: schemaFor('GET', '/api/v1/boards/:id/export.json') },
    async (req) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      const access = await boardAccess(app, req, id, 'ro');
      return serializeBoardExport(app.prisma, access);
    },
  );
}
