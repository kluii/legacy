import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup, unique } from './helpers.js';

let app: FastifyInstance;
const fixture = JSON.parse(readFileSync(new URL('./fixtures/board-state.json', import.meta.url), 'utf8')) as {
  state: string[];
  column: string[];
  card: string[];
  member: string[];
};

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function columnId(app: FastifyInstance, boardId: string, name: string): Promise<string> {
  const column = await app.prisma.column.findUnique({
    where: { board_id_name: { board_id: boardId, name } },
  });
  if (!column) throw new Error(`missing column ${name}`);
  return column.id;
}

async function shareToken(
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

describe('columns', () => {
  it('creates, renames, reorders and deletes columns', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/columns`,
      headers: { cookie: account.cookie },
      payload: { name: 'Blocked' },
    });
    expect(created.statusCode).toBe(201);
    const column = created.json<{ id: string; name: string; position: number }>();
    expect(column.name).toBe('Blocked');
    expect(column.position).toBeGreaterThan(3072);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/columns/${column.id}`,
      headers: { cookie: account.cookie },
      payload: { name: 'Waiting' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json<{ name: string }>().name).toBe('Waiting');

    const moved = await app.inject({
      method: 'PATCH',
      url: `/api/v1/columns/${column.id}`,
      headers: { cookie: account.cookie },
      payload: { position: 0 },
    });
    expect(moved.statusCode).toBe(200);
    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<{ columns: { name: string }[] }>().columns.map((c) => c.name)[0]).toBe('Waiting');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/columns/${column.id}`,
      headers: { cookie: account.cookie },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ deleted: true, id: column.id });
  });

  it('rejects duplicate column names with a conflict hint', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/columns`,
      headers: { cookie: account.cookie },
      payload: { name: 'To Do' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'conflict', hint: 'column names must be unique on a board' });
  });

  it('refuses to delete the last column', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    for (const name of ['In Progress', 'Done']) {
      const id = await columnId(app, board.id, name);
      await app.inject({
        method: 'DELETE',
        url: `/api/v1/columns/${id}`,
        headers: { cookie: account.cookie },
      });
    }
    const last = await columnId(app, board.id, 'To Do');
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/columns/${last}`,
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('conflict');
    expect(body.hint.toLowerCase()).toContain('at least one column');
  });
});

describe('cards', () => {
  it('creates a card by column NAME', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'Set up repo', column: 'To Do', tags: ['infra', 'backend'], assignee: 'alice' },
    });
    expect(res.statusCode).toBe(201);
    const card = res.json<Record<string, unknown>>();
    expect(card.title).toBe('Set up repo');
    expect(card.column_id).toBe(await columnId(app, board.id, 'To Do'));
    expect(card.tags).toEqual(['infra', 'backend']);
    expect(card.assignee).toBe('alice');
    expect(card.description).toBeNull();
  });

  it('keeps client_ref creation idempotent (200, same card)', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const payload = { title: 'Once', column: 'To Do', client_ref: unique('ref') };
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload,
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json<{ id: string }>().id).toBe(first.json<{ id: string }>().id);
    expect(await app.prisma.card.count({ where: { board_id: board.id } })).toBe(1);
  });

  it('treats an empty client_ref as no ref', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const payload = { title: 'empty ref', column: 'To Do', client_ref: '' };
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload,
    });
    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload,
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json<{ id: string }>().id).not.toBe(first.json<{ id: string }>().id);
  });

  it('moves a mid-column card to the end (round-1 append-only)', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const make = async (title: string) =>
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/boards/${board.id}/cards`,
          headers: { cookie: account.cookie },
          payload: { title, column: 'To Do' },
        })
      ).json<{ id: string }>();
    const a = await make('a');
    const b = await make('b');
    const c = await make('c');
    const moved = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${a.id}/move`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do' },
    });
    expect(moved.statusCode).toBe(200);
    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    const ids = state
      .json<{ cards: { id: string; column_id: string }[]; columns: { id: string; name: string }[] }>()
      .cards.filter((card) => card.column_id === state.json<{ columns: { id: string }[] }>().columns[0].id)
      .map((card) => card.id);
    expect(ids).toEqual([b.id, c.id, a.id]);
  });

  it('moves to the destination end; a same-column move sends the card last', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const make = async (title: string) =>
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/boards/${board.id}/cards`,
          headers: { cookie: account.cookie },
          payload: { title, column: 'To Do' },
        })
      ).json<{ id: string }>();
    const a = await make('a');
    const b = await make('b');
    const c = await make('c');

    // Requirement: dropping the first of 3 cards onto its own column appends it LAST.
    const toEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${a.id}/move`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do' },
    });
    expect(toEnd.statusCode).toBe(200);
    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    const todo = state
      .json<{ cards: { id: string; column_id: string }[]; columns: { id: string; name: string }[] }>()
      .cards.filter(
        (card) => card.column_id === state.json<{ columns: { id: string; name: string }[] }>().columns[0].id,
      );
    expect(todo.map((card) => card.id)).toEqual([b.id, c.id, a.id]);

    // Already last in the destination → idempotent no-op.
    const idempotent = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${a.id}/move`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do' },
    });
    expect(idempotent.statusCode).toBe(200);
    expect(idempotent.json<{ id: string }>().id).toBe(a.id);

    // Cross-column move also appends to the destination end.
    const moved = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${b.id}/move`,
      headers: { cookie: account.cookie },
      payload: { column: 'Done' },
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json<{ column_id: string }>().column_id).toBe(await columnId(app, board.id, 'Done'));
  });

  it('rejects a legacy position field on create with the round-1 hint', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'nope', column: 'To Do', position: 0 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: 'bad_request',
      hint: 'position field removed (round-1): cards always append to the end',
    });
  });

  it('patches fields and enforces the strict assignee picker', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { cookie: account.cookie },
        payload: { title: 'Task', column: 'To Do' },
      })
    ).json<{ id: string }>();

    const bad = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { assignee: 'nobody' },
    });
    expect(bad.statusCode).toBe(422);
    const body = bad.json<{ error: string; hint: string }>();
    expect(body.error).toBe('invalid_assignee');
    expect(body.hint).toContain('alice');
    expect(body.hint).toContain('bob');

    const good = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: {
        assignee: 'bob',
        title: 'Renamed',
        description: 'details',
        tags: ['x'],
        due_at: '2026-11-02',
      },
    });
    expect(good.statusCode).toBe(200);
    expect(
      good.json<{ assignee: string; title: string; description: string; tags: string[]; due_at: string }>(),
    ).toMatchObject({
      assignee: 'bob',
      title: 'Renamed',
      description: 'details',
      tags: ['x'],
      due_at: '2026-11-02T00:00:00.000Z',
    });
  });

  it('bulk quick-fill preserves input order with spaced positions', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards/bulk`,
      headers: { cookie: account.cookie },
      payload: { column: 'In Progress', lines: ['one', 'two', 'three'] },
    });
    expect(res.statusCode).toBe(201);
    const cards = res.json<{ cards: { title: string; position: number }[] }>().cards;
    expect(cards.map((c) => c.title)).toEqual(['one', 'two', 'three']);
    expect(cards[1].position - cards[0].position).toBeGreaterThan(1);
    expect(cards[2].position - cards[1].position).toBeGreaterThan(1);
  });

  it('deletes a card', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { cookie: account.cookie },
        payload: { title: 'Bye', column: 'To Do' },
      })
    ).json<{ id: string }>();
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: true, id: card.id });
    expect(await app.prisma.card.findUnique({ where: { id: card.id } })).toBeNull();
  });

  it('refuses the 5001st card with 409 cap_reached', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const column = await columnId(app, board.id, 'To Do');
    await app.prisma.card.createMany({
      data: Array.from({ length: 5000 }, (_, i) => ({
        board_id: board.id,
        column_id: column,
        title: `seed ${i}`,
        position: (i + 1) * 1024,
      })),
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'one too many', column: 'To Do' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: string }>().error).toBe('cap_reached');
  });
});

describe('board state', () => {
  it('matches the contract snapshot', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'state card', column: 'To Do', assignee: 'alice' },
    });
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-klui-level']).toBe('creator');
    const state = res.json<{
      level: string;
      columns: Record<string, unknown>[];
      cards: Record<string, unknown>[];
      member_names: Record<string, unknown>[];
    }>();
    expect(Object.keys(state).sort()).toEqual(fixture.state);
    expect(state.level).toBe('creator');
    expect(Object.keys(state.columns[0]).sort()).toEqual(fixture.column);
    expect(Object.keys(state.cards[0]).sort()).toEqual(fixture.card);
    expect(Object.keys(state.member_names[0]).sort()).toEqual(fixture.member);
  });
});

describe('Review Focus #2 — share token mode is current, not captured', () => {
  it('flips writes with the CURRENT link mode', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const token = await shareToken(app, board.id, account.cookie, 'ro');

    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.statusCode).toBe(200);
    expect(read.headers['x-klui-level']).toBe('ro');

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${token}` },
      payload: { title: 'not allowed', column: 'To Do' },
    });
    expect(blocked.statusCode).toBe(403);
    const body = blocked.json<{ error: string; hint: string }>();
    expect(body.error).toBe('forbidden');
    expect(body.hint.toLowerCase()).toContain('read-only');

    await shareToken(app, board.id, account.cookie, 'rw');
    const allowed = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${token}` },
      payload: { title: 'now allowed', column: 'To Do' },
    });
    expect(allowed.statusCode).toBe(201);
  });
});
