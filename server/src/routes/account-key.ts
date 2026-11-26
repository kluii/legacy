import type { FastifyInstance } from 'fastify';
import { issueAccountKey, revokeAccountKeys } from '../services/keys.js';
import { accountUser } from './me.js';
import { schemaFor } from './schema.js';

export function registerAccountKeyRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/me/key/regenerate',
    { schema: schemaFor('POST', '/api/v1/me/key/regenerate') },
    async (req) => {
      const user = await accountUser(req, app.prisma);
      const { plaintext } = await issueAccountKey(app.prisma, user.id);
      return { key: plaintext };
    },
  );

  app.delete('/api/v1/me/key', { schema: schemaFor('DELETE', '/api/v1/me/key') }, async (req) => {
    const user = await accountUser(req, app.prisma);
    await revokeAccountKeys(app.prisma, user.id);
    return { revoked: true };
  });
}
