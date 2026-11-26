import { randomUUID } from 'node:crypto';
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

/**
 * Round-4 board-scoped agent keys: creator-issued klub_ tokens that reach
 * EXACTLY one board at ro|rw, revocable, TTL-able, REST-only (MCP refuses).
 */
async function issueKey(
  boardId: string,
  cookie: string,
  payload: Record<string, unknown> = { level: 'ro' },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/keys`,
    headers: { cookie },
    payload,
  });
  return { status: res.statusCode, body: res.json<Record<string, unknown>>() };
}

describe('board keys', () => {
  it('creator mints a klub_ key; the plaintext works and reaches exactly the board', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);

    const issued = await issueKey(board.id, owner.cookie, {
      level: 'ro',
      label: 'review-agent',
      expires_in_days: 14,
    });
    expect(issued.status).toBe(201);
    const plaintext = String(issued.body.key);
    expect(plaintext).toMatch(/^klub_[A-Za-z0-9]{32}$/);
    expect(issued.body.label).toBe('review-agent');
    expect(issued.body.expires_at).toBeTypeOf('string');
    expect(issued.body.last4).toBe(plaintext.slice(-4));

    const boards = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(boards.statusCode).toBe(200);
    const rows = boards.json<{ id: string; role: string }[]>();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(board.id);
    expect(rows[0]!.role).toBe('ro');

    // The key sees its state (ro)…
    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json<{ level: string }>().level).toBe('ro');
  });

  it('a board key NEVER reaches another board (silent not_found, no leak)', async () => {
    const owner = await signup(app);
    const a = await createBoard(app, owner);
    const b = await createBoard(app, owner);
    const key = await issueKey(a.id, owner.cookie);
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${b.id}/state`,
      headers: { authorization: `Bearer ${String(key.body.key)}` },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json<{ error: string }>().error).toBe('not_found');

    // The foreign board does not even appear in listBoards for that key row.
    const boards = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${String(key.body.key)}` },
    });
    expect(boards.json<{ id: string }[]>().some((r) => r.id === b.id)).toBe(false);
  });

  it('ro cannot write, rw can; creator-only mint; klub_ cannot mint keys either', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });

    const ro = await issueKey(board.id, owner.cookie, { level: 'ro' });
    const rw = await issueKey(board.id, owner.cookie, { level: 'rw' });

    const denied = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${String(ro.body.key)}` },
      payload: { title: 'nope', column: 'To Do' },
    });
    expect(denied.statusCode).toBe(403);

    const allowed = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${String(rw.body.key)}` },
      payload: { title: 'yes', column: 'To Do' },
    });
    expect(allowed.statusCode).toBe(201);

    const memberMint = await issueKey(board.id, member.cookie);
    expect(memberMint.status).toBe(403);

    const keyMint = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/keys`,
      headers: { authorization: `Bearer ${String(rw.body.key)}` },
      payload: { level: 'rw' },
    });
    expect(keyMint.statusCode).toBe(401); // klub_ is not an account credential
  });

  it('revocation kills the key on its next use; expired keys die too', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);
    const key = await issueKey(board.id, owner.cookie, { level: 'rw' });
    const plaintext = String(key.body.key);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/keys`,
      headers: { cookie: owner.cookie },
    });
    const row = list.json<{ id: string; last4: string }[]>().find((entry) => entry.id === key.body.id)!;
    expect(row.last4).toBe(plaintext.slice(-4));

    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/boards/${board.id}/keys/${String(key.body.id)}`,
      headers: { cookie: owner.cookie },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json<{ revoked: boolean }>().revoked).toBe(true);

    const afterRevoke = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(afterRevoke.statusCode).toBe(401);
    expect(afterRevoke.json<{ hint: string }>().hint).toContain('revoked');

    const missing = await app.inject({
      method: 'DELETE',
      url: `/api/v1/boards/${board.id}/keys/${randomUUID()}`,
      headers: { cookie: owner.cookie },
    });
    expect(missing.statusCode).toBe(404);

    // TTL expiry, fudged directly in the DB
    const expired = await issueKey(board.id, owner.cookie, { level: 'ro', expires_in_days: 365 });
    await app.prisma.boardKey.update({
      where: { id: String(expired.body.id) },
      data: { expires_at: new Date(Date.now() - 1000) },
    });
    const afterExpire = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${String(expired.body.key)}` },
    });
    expect(afterExpire.statusCode).toBe(401);
    expect(afterExpire.json<{ hint: string }>().hint).toContain('expired');
  });

  it('caps at 20 active keys per board and MCP refuses klub_ credentials', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);
    let lastPlaintext = '';
    for (let i = 0; i < 20; i++) {
      const minted = await issueKey(board.id, owner.cookie, { level: 'ro' });
      expect(minted.status).toBe(201);
      lastPlaintext = String(minted.body.key);
    }
    const over = await issueKey(board.id, owner.cookie, { level: 'ro' });
    expect(over.status).toBe(409);
    expect(over.body.error).toBe('cap_reached');

    // A nonexistent klub_ token just resolves to no credential → 401.
    const unknownToken = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer klub_${'x'.repeat(32)}`, 'content-type': 'application/json' },
      payload: {},
    });
    expect(unknownToken.statusCode).toBe(401);

    // A REAL, live board key gets the explicit REST-scoped refusal → 403.
    const liveKey = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${lastPlaintext}`, 'content-type': 'application/json' },
      payload: {},
    });
    expect(liveKey.statusCode).toBe(403);
    expect(liveKey.json<{ hint: string }>().hint).toContain('REST');
  });
});
