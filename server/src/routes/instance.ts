import type { FastifyInstance } from 'fastify';
import { schemaFor } from './schema.js';

export function registerInstanceRoutes(app: FastifyInstance): void {
  app.get('/api/v1/instance', { schema: schemaFor('GET', '/api/v1/instance') }, async () => ({
    name: process.env.KLUI_INSTANCE_NAME?.trim() || 'Klui',
  }));
}
