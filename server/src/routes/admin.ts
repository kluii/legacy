import type { FastifyInstance } from 'fastify';
import { httpError } from '../lib/errors.js';
import { hashPassword } from '../services/users.js';
import { accountUser } from './me.js';
import { schemaFor } from './schema.js';

function forbidden(): never {
  throw httpError(
    403,
    'forbidden',
    'this page is restricted to the instance admin (first registered account)',
  );
}

export function registerAdminRoutes(app: FastifyInstance): void {
  app.get('/api/v1/admin/users', { schema: schemaFor('GET', '/api/v1/admin/users') }, async (req) => {
    const user = await accountUser(req, app.prisma);
    if (!user.is_instance_admin) forbidden();
    const users = await app.prisma.user.findMany({ orderBy: { created_at: 'asc' } });
    return users.map((row) => ({
      id: row.id,
      username: row.username,
      email: row.email,
      is_instance_admin: row.is_instance_admin,
      created_at: row.created_at.toISOString(),
    }));
  });

  // Round-3 recovery: the UI ships this call (admin page) — make the backend real.
  app.post(
    '/api/v1/admin/users/:id/password-reset',
    { schema: schemaFor('POST', '/api/v1/admin/users/:id/password-reset') },
    async (req) => {
      const admin = await accountUser(req, app.prisma);
      if (!admin.is_instance_admin) forbidden();
      const { id } = req.params as { id: string };
      const target = await app.prisma.user.findUnique({ where: { id } });
      if (!target) throw httpError(404, 'not_found', 'no such account — GET /admin/users returns the ids');
      const body = req.body as { password: string };
      await app.prisma.user.update({
        where: { id },
        data: { password_hash: await hashPassword(body.password) },
      });
      return { ok: true as const };
    },
  );
}
