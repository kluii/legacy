import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup, unique } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

describe('PATCH /me', () => {
  it('updates the email for a session credential and returns the resulting profile', async () => {
    const account = await signup(app);
    const email = `${unique('new')}@example.com`;

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { cookie: account.cookie },
      payload: { email },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ username: string; email: string; is_instance_admin: boolean; key: null }>();
    expect(body.username).toBe(account.username);
    expect(body.email).toBe(email);
    expect(body.is_instance_admin).toBe(account.is_instance_admin);
    expect(body.key).toBeNull();

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: account.cookie } });
    expect(me.json<{ email: string }>().email).toBe(email);
  });

  it('accepts an account key credential', async () => {
    const account = await signup(app);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const email = `${unique('keyed')}@example.com`;

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${plaintext}` },
      payload: { email },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json<{ email: string }>().email).toBe(email);
  });

  it('rejects a duplicate email with 409 conflict and an actionable hint', async () => {
    const first = await signup(app);
    const second = await signup(app);

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { cookie: first.cookie },
      payload: { email: second.email },
    });

    expect(res.statusCode).toBe(409);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('conflict');
    expect(body.hint.toLowerCase()).toContain('email');
  });

  it('rejects an invalid email with 400 bad_request and a validation hint', async () => {
    const account = await signup(app);

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { cookie: account.cookie },
      payload: { email: 'not-an-email' },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('bad_request');
    expect(body.hint.toLowerCase()).toContain('email');
  });

  it('does not accept a share token', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);
    const share = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: owner.cookie },
      payload: { mode: 'ro' },
    });
    const token = String(share.json<{ share_url: string }>().share_url).split('/b/')[1];

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { email: `${unique('share')}@example.com` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json<{ error: string }>().error).toBe('invalid_credential');
  });

  it('requires a credential', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      payload: { email: `${unique('anon')}@example.com` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json<{ error: string }>().error).toBe('invalid_credential');
  });
});
