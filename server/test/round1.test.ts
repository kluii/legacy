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

async function share(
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
  return String(res.json<{ share_url: string }>().share_url).split('/b/')[1];
}

async function createCard(
  app: FastifyInstance,
  boardId: string,
  cookie: string,
  payload: Record<string, unknown>,
) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload: { column: 'To Do', ...payload },
  });
}

describe('round-1 tags', () => {
  it('validates ≤8, rejects empty names, dedupes and keeps case', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    const tooMany = await createCard(app, board.id, account.cookie, {
      title: 'x',
      tags: Array.from({ length: 9 }, (_, i) => `t${i}`),
    });
    expect(tooMany.statusCode).toBe(400);

    const empty = await createCard(app, board.id, account.cookie, { title: 'x', tags: [''] });
    expect(empty.statusCode).toBe(400);

    const res = await createCard(app, board.id, account.cookie, {
      title: 'Tagged',
      tags: ['Infra', 'infra', 'Infra'],
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ tags: string[] }>().tags).toEqual(['Infra', 'infra']);
  });

  it('gives unknown tag names a stable hash-derived #hex color', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await createCard(app, board.id, account.cookie, { title: 'Tagged', tags: ['infra'] });

    const first = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: account.cookie },
    });
    expect(first.statusCode).toBe(200);
    const tags = first.json<{ name: string; color: string }[]>();
    expect(tags).toEqual([{ name: 'infra', color: expect.stringMatching(/^#[0-9a-f]{6}$/) }]);

    const second = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: account.cookie },
    });
    expect(second.json()).toEqual(tags);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<{ tag_colors: unknown[] }>().tag_colors).toEqual(tags);
  });
});

describe('round-1 due dates', () => {
  it('accepts YYYY-MM-DD only and clears with null', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    for (const due_at of ['2026-02-30', '11/02/2026', '2026-1-2']) {
      const invalid = await createCard(app, board.id, account.cookie, { title: 'x', due_at });
      expect(invalid.statusCode).toBe(400);
    }

    const valid = await createCard(app, board.id, account.cookie, { title: 'Due', due_at: '2026-11-02' });
    expect(valid.statusCode).toBe(201);
    const card = valid.json<{ id: string; due_at: string }>();
    expect(card.due_at).toBe('2026-11-02T00:00:00.000Z');

    const cleared = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { due_at: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json<{ due_at: null }>().due_at).toBeNull();
  });
});

describe('round-1 tag palette', () => {
  it('creator PUT upserts colors; empty keeps; readers GET; writers cannot PUT', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    const put = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: account.cookie },
      payload: { infra: '#123456', ghost: '#abcdef' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json<{ name: string; color: string }[]>()).toEqual([
      { name: 'ghost', color: '#abcdef' },
      { name: 'infra', color: '#123456' },
    ]);

    const keep = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: account.cookie },
      payload: { infra: '' },
    });
    expect(keep.statusCode).toBe(200);
    expect(keep.json<{ name: string; color: string }[]>().find((t) => t.name === 'infra')?.color).toBe(
      '#123456',
    );

    const badHex = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: account.cookie },
      payload: { infra: 'red' },
    });
    expect(badHex.statusCode).toBe(400);

    await createCard(app, board.id, account.cookie, { title: 'Tagged', tags: ['infra', 'unknown'] });
    const readerToken = await share(app, board.id, account.cookie, 'ro');
    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { authorization: `Bearer ${readerToken}` },
    });
    expect(read.statusCode).toBe(200);
    const tags = read.json<{ name: string; color: string }[]>();
    expect(tags.find((t) => t.name === 'infra')?.color).toBe('#123456');
    expect(tags.find((t) => t.name === 'unknown')?.color).toMatch(/^#[0-9a-f]{6}$/);

    const writerToken = await share(app, board.id, account.cookie, 'rw');
    const denied = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { authorization: `Bearer ${writerToken}` },
      payload: { infra: '#000000' },
    });
    expect(denied.statusCode).toBe(403);
  });
});

describe('round-1 exports', () => {
  it('writes the tags + due suffix and keeps the plain line otherwise', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { name: 'Round One' });
    await createCard(app, board.id, account.cookie, {
      title: 'Ship it',
      tags: ['tag1', 'tag2'],
      assignee: 'alice',
      due_at: '2026-11-02',
    });
    await createCard(app, board.id, account.cookie, { title: 'Plain' });

    const md = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { cookie: account.cookie },
    });
    expect(md.body).toContain('- [ ] **tag1, tag2** Ship it — @[alice] — due 2026-11-02');
    expect(md.body).toContain('- [ ] Plain');

    const json = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.json`,
      headers: { cookie: account.cookie },
    });
    const cards = json.json<{ cards: { title: string; tags: string[]; due_at: string | null }[] }>().cards;
    expect(cards.find((c) => c.title === 'Ship it')).toMatchObject({
      tags: ['tag1', 'tag2'],
      due_at: '2026-11-02T00:00:00.000Z',
    });
    expect(cards.find((c) => c.title === 'Plain')).toMatchObject({ tags: [], due_at: null });
  });
});
