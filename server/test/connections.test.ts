import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { resolveBoardAccess } from '../src/services/access.js';
import { issueAccountKey } from '../src/services/keys.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function setMode(
  app: FastifyInstance,
  boardId: string,
  cookie: string,
  mode: 'ro' | 'rw',
): Promise<string> {
  const res = await app.inject({
    method: 'PUT',
    url: `/api/v1/boards/${boardId}/share`,
    headers: { cookie },
    payload: { mode },
  });
  expect(res.statusCode).toBe(200);
  return String(res.json<{ share_url: string }>().share_url).split('/b/')[1];
}

function openHeaders(cookie: string, token: string) {
  return { cookie, authorization: `Bearer ${token}` };
}

describe('connections', () => {
  it('connects a logged-in opener at the current link mode, idempotently', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    const token = await setMode(app, board.id, owner.cookie, 'rw');

    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json<{ level: string }>().level).toBe('rw');

    await setMode(app, board.id, owner.cookie, 'ro');
    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    expect(second.statusCode).toBe(200);
    expect(second.json<{ level: string }>().level).toBe('rw');

    const count = await app.prisma.connection.count({ where: { board_id: board.id, user_id: member.id } });
    expect(count).toBe(1);

    const connections = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/connections`,
      headers: { cookie: owner.cookie },
    });
    expect(connections.statusCode).toBe(200);
    const rows =
      connections.json<{ user_id: string; username: string; level: string; created_at: string }[]>();
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(member.id);
    expect(rows[0].username).toBe(member.username);
    expect(rows[0].level).toBe('rw');
    expect(typeof rows[0].created_at).toBe('string');
  });

  it('lets the creator change a connection level; the account key honors it', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    const token = await setMode(app, board.id, owner.cookie, 'ro');
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);

    const before = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(before.json<{ role: string }[]>().find((r) => r.role === 'ro')).toBeTruthy();

    const update = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/connections/${member.id}`,
      headers: { cookie: owner.cookie },
      payload: { level: 'rw' },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json<{ level: string }>().level).toBe('rw');

    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${plaintext}` },
    });
    const row = after.json<{ id: string; role: string }[]>().find((r) => r.id === board.id);
    expect(row?.role).toBe('rw');
  });

  it('revoke drops the connection: the key can no longer resolve the board', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    const token = await setMode(app, board.id, owner.cookie, 'ro');
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);

    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/boards/${board.id}/connections/${member.id}`,
      headers: { cookie: owner.cookie },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json()).toEqual({ revoked: true, user_id: member.id });

    const boards = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(boards.json<{ id: string }[]>().some((b) => b.id === board.id)).toBe(false);

    const credential = await (
      await import('../src/plugins/auth.js')
    ).resolveCredential(`Bearer ${plaintext}`, undefined, undefined, app.prisma);
    await expect(resolveBoardAccess(app.prisma, credential, board.id)).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });

  it('Review Focus #1: a connected key cannot resolve a foreign board id', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const connected = await createBoard(app, owner, { name: 'connected' });
    const foreign = await createBoard(app, owner, { name: 'foreign' });
    const token = await setMode(app, connected.id, owner.cookie, 'ro');
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${connected.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);
    const credential = await (
      await import('../src/plugins/auth.js')
    ).resolveCredential(`Bearer ${plaintext}`, undefined, undefined, app.prisma);
    await expect(resolveBoardAccess(app.prisma, credential, foreign.id)).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });

  it('cannot auto-connect from a guessed board id or a regenerated link', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    const token = await setMode(app, board.id, owner.cookie, 'rw');

    const guess = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: { cookie: member.cookie },
    });
    expect(guess.statusCode).toBe(403);

    await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: owner.cookie },
      payload: { regenerate: true },
    });
    const stale = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    expect(stale.statusCode).toBe(404);
    expect(await app.prisma.connection.count({ where: { board_id: board.id } })).toBe(0);
  });

  it('hides the connections table from non-creators', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    const token = await setMode(app, board.id, owner.cookie, 'ro');
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: openHeaders(member.cookie, token),
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/connections`,
      headers: { cookie: member.cookie },
    });
    expect(res.statusCode).toBe(403);
  });
});
