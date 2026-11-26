import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { bus } from '../src/realtime/bus.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

function tokenFromUrl(url: string): string {
  const token = url.split('/b/')[1];
  if (!token) throw new Error(`not a share URL: ${url}`);
  return token;
}

describe('share links', () => {
  it('sets mode live and the anonymous token resolves the CURRENT mode', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    const rw = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { mode: 'rw' },
    });
    expect(rw.statusCode).toBe(200);
    const rwBody = rw.json<{ share_url: string; mode: string; share_version: number }>();
    expect(rwBody.mode).toBe('rw');
    expect(rwBody.share_url).toMatch(/^https?:\/\/.+\/b\/sl_/);
    const token = tokenFromUrl(rwBody.share_url);

    const asRw = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(asRw.statusCode).toBe(200);
    expect(asRw.json<{ role: string }[]>()[0].role).toBe('rw');

    const ro = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { mode: 'ro' },
    });
    expect(ro.json<{ mode: string }>().mode).toBe('ro');

    const asRo = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(asRo.json<{ role: string }[]>()[0].role).toBe('ro');
  });

  it('regenerates the token; the old link returns not_found with a regenerated hint', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const first = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { mode: 'rw' },
    });
    const oldToken = tokenFromUrl(first.json<{ share_url: string }>().share_url);

    const regen = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { regenerate: true },
    });
    expect(regen.statusCode).toBe(200);
    const body = regen.json<{ share_url: string; mode: string; share_version: number }>();
    expect(body.share_version).toBe(2);
    expect(body.mode).toBe('rw');
    const newToken = tokenFromUrl(body.share_url);
    expect(newToken).not.toBe(oldToken);

    const stale = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(stale.statusCode).toBe(404);
    const staleBody = stale.json<{ error: string; hint: string }>();
    expect(staleBody.error).toBe('not_found');
    expect(staleBody.hint.toLowerCase()).toContain('regenerat');

    const fresh = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${newToken}` },
    });
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json<{ role: string }[]>()[0].role).toBe('rw');
  });

  it('never broadcasts the plaintext share token in board.updated', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const seen: unknown[] = [];
    const stop = bus.listen(board.id, (event) => {
      if (event.type === 'board.updated') seen.push(event.payload);
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { mode: 'rw', regenerate: true },
    });
    stop();
    const serialized = JSON.stringify(seen);
    expect(serialized).not.toContain('sl_');
    expect(serialized).not.toContain('share_url');
  });

  it('restricts share settings to the creator', async () => {
    const owner = await signup(app);
    const stranger = await signup(app);
    const board = await createBoard(app, owner);
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: stranger.cookie },
      payload: { mode: 'rw' },
    });
    expect(res.statusCode).toBe(404);
  });
});
