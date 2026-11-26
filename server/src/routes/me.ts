import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Prisma, type PrismaClient, type User } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import { schemaFor } from './schema.js';

const ACCOUNT_HINT =
  "this endpoint needs an account credential: send 'Authorization: Bearer klui_<account key>' or sign in with the klui_session cookie";

/** Resolve the account behind a session or account-key credential. */
export async function accountUser(req: FastifyRequest, prisma: PrismaClient): Promise<User> {
  const cred = req.credential;
  const userId = cred && (cred.kind === 'session' || cred.kind === 'key') ? cred.user?.id : undefined;
  if (!userId) throw httpError(401, 'invalid_credential', ACCOUNT_HINT);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw httpError(401, 'invalid_credential', ACCOUNT_HINT);
  return user;
}

async function meView(prisma: PrismaClient, user: User) {
  const activeKey = await prisma.accountKey.findFirst({
    where: { user_id: user.id, revoked_at: null },
    orderBy: { created_at: 'desc' },
  });
  return {
    username: user.username,
    email: user.email,
    is_instance_admin: user.is_instance_admin,
    key: activeKey
      ? { last4: activeKey.last4.slice(-4), created_at: activeKey.created_at.toISOString() }
      : null,
  };
}

export function registerMeRoutes(app: FastifyInstance): void {
  app.get('/api/v1/me', { schema: schemaFor('GET', '/api/v1/me') }, async (req) => {
    return meView(app.prisma, await accountUser(req, app.prisma));
  });

  app.patch('/api/v1/me', { schema: schemaFor('PATCH', '/api/v1/me') }, async (req) => {
    const user = await accountUser(req, app.prisma);
    const { email } = req.body as { email: string };
    try {
      const updated = await app.prisma.user.update({ where: { id: user.id }, data: { email } });
      return await meView(app.prisma, updated);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw httpError(409, 'conflict', 'email is taken; choose another address');
      }
      throw err;
    }
  });
}
