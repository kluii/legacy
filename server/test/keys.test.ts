import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function regenerate(accountCookie: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/me/key/regenerate',
    headers: { cookie: accountCookie },
  });
  expect(res.statusCode).toBe(200);
  return res.json<{ key: string }>().key;
}

describe('account keys', () => {
  it('reveals the plaintext key once and exposes only last4 afterwards', async () => {
    const account = await signup(app);
    const key = await regenerate(account.cookie);
    expect(key).toMatch(/^klui_[A-Za-z0-9]{32}$/);

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: account.cookie } });
    const body = me.json<{ key: { last4: string; created_at: string } | null }>();
    expect(body.key?.last4).toBe(key.slice(-4));
    expect(typeof body.key?.created_at).toBe('string');

    const regenerateAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/me/key/regenerate',
      headers: { cookie: account.cookie },
    });
    expect(regenerateAgain.json<Record<string, unknown>>()).not.toHaveProperty('last4');
  });

  it('invalidates the previous key on regenerate with a helpful 401', async () => {
    const account = await signup(app);
    const oldKey = await regenerate(account.cookie);
    await regenerate(account.cookie);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${oldKey}` },
    });
    expect(res.statusCode).toBe(401);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('invalid_credential');
    expect(body.hint.toLowerCase()).toContain('regenerat');
  });

  it('deletes the key: 401 afterwards', async () => {
    const account = await signup(app);
    const key = await regenerate(account.cookie);
    const del = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me/key',
      headers: { cookie: account.cookie },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ revoked: true });

    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${key}` },
    });
    expect(after.statusCode).toBe(401);
  });

  it('resolves owner boards as creator through the key', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const key = await regenerate(account.cookie);

    const boards = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${key}` },
    });
    expect(boards.statusCode).toBe(200);
    expect(boards.json<{ id: string; role: string }[]>().find((b) => b.id === board.id)?.role).toBe(
      'creator',
    );

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(state.statusCode).toBe(200);
    expect(state.headers['x-klui-level']).toBe('creator');
  });

  it('resolves a connected board at the connection level', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({
      data: { user_id: member.id, board_id: board.id, level: 'ro' },
    });
    const key = await regenerate(member.cookie);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(state.statusCode).toBe(200);
    expect(state.headers['x-klui-level']).toBe('ro');
    expect(state.json<{ level: string }>().level).toBe('ro');
  });

  it("Review Focus #3 (partial): revoked connection makes the key's state call not_found", async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });
    const key = await regenerate(member.cookie);

    const before = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(before.statusCode).toBe(200);

    await app.prisma.connection.delete({
      where: { user_id_board_id: { user_id: member.id, board_id: board.id } },
    });

    const after = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${key}` },
    });
    expect(after.statusCode).toBe(404);
    expect(after.json<{ error: string }>().error).toBe('not_found');
  });

  it('rate-limits writes per credential with 429 + Retry-After', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const key = await regenerate(account.cookie);
    let last = { statusCode: 0, retryAfter: undefined as unknown };
    for (let i = 0; i < 31; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { authorization: `Bearer ${key}` },
        payload: { title: `rate ${i}`, column: 'To Do' },
      });
      last = { statusCode: res.statusCode, retryAfter: res.headers['retry-after'] };
    }
    expect(last.statusCode).toBe(429);
    expect(Number(last.retryAfter)).toBeGreaterThan(0);
  });
});
