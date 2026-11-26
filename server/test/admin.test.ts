import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, signup } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

/**
 * Round-3 admin recovery: the admin page ships a password-reset call — the
 * backend becomes real (ids in the list + POST /admin/users/:id/password-reset).
 * The flag, not the first-account race, is what the routes check — promote
 * explicitly (the dev DB is persistent, "first ever" is not this file's call).
 */
async function promote(app: FastifyInstance, userId: string): Promise<void> {
  await app.prisma.user.update({ where: { id: userId }, data: { is_instance_admin: true } });
}

describe('admin users + recovery', () => {
  it('returns ids to the instance admin and 403 for everyone else', async () => {
    const admin = await signup(app);
    const other = await signup(app);
    await promote(app, admin.id);

    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { cookie: other.cookie },
    });
    expect(denied.statusCode).toBe(403);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { cookie: admin.cookie },
    });
    expect(res.statusCode).toBe(200);
    const rows = res.json<{ id: string; username: string; is_instance_admin: boolean }[]>();
    const target = rows.find((r) => r.username === other.username);
    expect(target).toBeDefined();
    expect(target!.id).toBe(other.id);
  });

  it('password-reset lets the owner log back in with the new password', async () => {
    const admin = await signup(app);
    const target = await signup(app);
    await promote(app, admin.id);

    const reset = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/password-reset`,
      headers: { cookie: admin.cookie },
      payload: { password: 'fresh-pass-1234' },
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json<{ ok: boolean }>().ok).toBe(true);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: target.username, password: 'fresh-pass-1234' },
    });
    expect(login.statusCode).toBe(200);
  });

  it('rejects weak passwords, unknown ids, non-admins', async () => {
    const admin = await signup(app);
    const target = await signup(app);
    await promote(app, admin.id);

    const weak = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/password-reset`,
      headers: { cookie: admin.cookie },
      payload: { password: 'nope' },
    });
    expect(weak.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${randomUUID()}/password-reset`,
      headers: { cookie: admin.cookie },
      payload: { password: 'fine-pass-1234' },
    });
    expect(unknown.statusCode).toBe(404);

    const nonAdmin = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${target.id}/password-reset`,
      headers: { cookie: target.cookie },
      payload: { password: 'fine-pass-1234' },
    });
    expect(nonAdmin.statusCode).toBe(403);
  });
});
