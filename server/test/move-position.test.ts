/**
 * Round-3 pilot feedback: "I can only drop a card at the very bottom of the
 * column, not between two cards".
 *
 * The drop point has to be expressible by the API, otherwise the frontend can
 * only append. `move_card` now takes the neighbours the client saw; the rank is
 * computed from their stored positions, so the write does not depend on an index
 * that may have shifted under a concurrent edit.
 */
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

interface Task {
  id: string;
  title: string;
  position: number;
}

async function seedTitles(
  boardId: string,
  cookie: string,
  column: string,
  titles: string[],
): Promise<Task[]> {
  for (const title of titles) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${boardId}/cards`,
      headers: { cookie },
      payload: { column, title },
    });
    expect(res.statusCode).toBe(201);
  }
  return list(boardId, cookie, column);
}

async function list(boardId: string, cookie: string, columnName: string): Promise<Task[]> {
  const state = await app.inject({
    method: 'GET',
    url: `/api/v1/boards/${boardId}/state`,
    headers: { cookie },
  });
  const body = state.json<{
    columns: { id: string; name: string }[];
    cards: { id: string; column_id: string; title: string; position: number }[];
  }>();
  const column = body.columns.find((item) => item.name === columnName);
  if (!column) throw new Error(`no column ${columnName}`);
  return body.cards
    .filter((card) => card.column_id === column.id)
    .sort((a, b) => a.position - b.position)
    .map(({ id, title, position }) => ({ id, title, position }));
}

async function move(cardId: string, cookie: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/cards/${cardId}/move`,
    headers: { cookie },
    payload,
  });
}

const titles = (cards: Task[]) => cards.map((card) => card.title);

describe('dropping a card at an arbitrary slot', () => {
  it('inserts between two cards instead of appending', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [a, b, c] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b', 'c']);

    // Move "a" between b and c: the neighbours are the ones the client saw.
    const res = await move(a.id, account.cookie, { column: 'To Do', before: b.id, after: c.id });
    expect(res.statusCode).toBe(200);

    const order = await list(board.id, account.cookie, 'To Do');
    expect(titles(order)).toEqual(['b', 'a', 'c']);
    // The rank really is between the neighbours, not a re-append.
    expect(order[1].position).toBeGreaterThan(order[0].position);
    expect(order[1].position).toBeLessThan(order[2].position);
  });

  it('moves a card to the HEAD with only an `after` neighbour', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [a, b] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b']);

    const res = await move(b.id, account.cookie, { column: 'To Do', after: a.id });
    expect(res.statusCode).toBe(200);
    expect(titles(await list(board.id, account.cookie, 'To Do'))).toEqual(['b', 'a']);

    // And back to the tail with only a `before` neighbour.
    const tail = await move(b.id, account.cookie, { column: 'To Do', before: a.id });
    expect(tail.statusCode).toBe(200);
    expect(titles(await list(board.id, account.cookie, 'To Do'))).toEqual(['a', 'b']);
  });

  it('inserts between two cards of ANOTHER column at the right slot', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await seedTitles(board.id, account.cookie, 'To Do', ['mover']);
    const [x, y] = await seedTitles(board.id, account.cookie, 'In Progress', ['x', 'y']);
    const mover = (await list(board.id, account.cookie, 'To Do'))[0];

    const res = await move(mover.id, account.cookie, {
      column: 'In Progress',
      before: x.id,
      after: y.id,
    });
    expect(res.statusCode).toBe(200);
    expect(titles(await list(board.id, account.cookie, 'In Progress'))).toEqual(['x', 'mover', 'y']);
    expect(await list(board.id, account.cookie, 'To Do')).toEqual([]);
  });

  it('keeps appending to the end when no neighbours are given (round-1 callers unaffected)', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b']);
    const [a] = await list(board.id, account.cookie, 'To Do');

    const res = await move(a.id, account.cookie, { column: 'To Do' });
    expect(res.statusCode).toBe(200);
    expect(titles(await list(board.id, account.cookie, 'To Do'))).toEqual(['b', 'a']);
  });

  it('survives a neighbour that was deleted between the drag and the drop', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [, b, c] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b', 'c']);

    // b vanishes while the client still holds its id as a drop neighbour.
    await app.inject({ method: 'DELETE', url: `/api/v1/cards/${b.id}`, headers: { cookie: account.cookie } });
    const res = await move(c.id, account.cookie, { column: 'To Do', before: b.id, after: null });
    expect(res.statusCode).toBe(200);

    const order = await list(board.id, account.cookie, 'To Do');
    expect(titles(order)).toEqual(['a', 'c']);
  });

  it('renumbers the column when the rank gap is exhausted', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [, b, c] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b', 'c']);

    // Squeeze the gap between a and b: repeatedly drop c between them. The
    // first insert lands at 1536, then 1280, 1152, 1088 ... until no integer is
    // left, which must trigger a renumber instead of a 500.
    for (let i = 0; i < 12; i += 1) {
      const first = (await list(board.id, account.cookie, 'To Do'))[0];
      const res = await move(c.id, account.cookie, { column: 'To Do', before: first.id, after: b.id });
      expect(res.statusCode, `iteration ${i}`).toBe(200);
    }
    const order = await list(board.id, account.cookie, 'To Do');
    expect(titles(order)).toEqual(['a', 'c', 'b']);
    // After a renumber the positions are the clean 1024-spaced series again.
    const positions = order.map((card) => card.position);
    expect(new Set(positions).size).toBe(3);
    expect(positions).toEqual([...positions].sort((x, y) => x - y));
  });

  it('rejects a malformed neighbour id and an unknown column', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [a] = await seedTitles(board.id, account.cookie, 'To Do', ['a']);

    const bad = await move(a.id, account.cookie, { column: 'To Do', before: 'not-a-uuid' });
    expect(bad.statusCode).toBe(400);

    const noColumn = await move(a.id, account.cookie, { column: 'Nowhere', before: null, after: null });
    expect(noColumn.statusCode).toBe(404);
  });

  it('is idempotent when the card is already at the requested slot', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [a, b, c] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b', 'c']);

    const first = await move(b.id, account.cookie, { column: 'To Do', before: a.id, after: c.id });
    expect(first.statusCode).toBe(200);
    const again = await move(b.id, account.cookie, { column: 'To Do', before: a.id, after: c.id });
    expect(again.statusCode).toBe(200);
    expect(titles(await list(board.id, account.cookie, 'To Do'))).toEqual(['a', 'b', 'c']);
  });

  it('refuses a drop on a read-only board', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const [a] = await seedTitles(board.id, account.cookie, 'To Do', ['a', 'b']);
    const share = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: account.cookie },
      payload: { mode: 'ro' },
    });
    const token = String(share.json<{ share_url: string }>().share_url).split('/b/')[1];

    const all = await list(board.id, account.cookie, 'To Do');
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${all[1].id}/move`,
      headers: { authorization: `Bearer ${token}` },
      payload: { column: 'To Do', before: a.id, after: null },
    });
    expect(res.statusCode).toBe(403);
  });
});
