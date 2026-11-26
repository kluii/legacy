/**
 * Round-2 pilot feedback: "ability to check them done".
 *
 * The flag belongs to the card, not to a column: a checked card stays where it
 * is, keeps its tags and deadline, and can be reopened. These tests pin the
 * three surfaces that carry it — REST, MCP and the markdown export — because a
 * checkbox that only survives a page reload is not a feature.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createBoard, makeApp, signup } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function createCard(boardId: string, cookie: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload: { column: 'To Do', ...payload },
  });
}

async function patchCard(cardId: string, cookie: string, payload: Record<string, unknown>) {
  return app.inject({
    method: 'PATCH',
    url: `/api/v1/cards/${cardId}`,
    headers: { cookie },
    payload,
  });
}

describe('card done flag (REST)', () => {
  it('defaults to false, is set at creation, and survives a re-read', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    const plain = await createCard(board.id, account.cookie, { title: 'Plain' });
    expect(plain.statusCode).toBe(201);
    expect(plain.json<{ done: boolean }>().done).toBe(false);

    const checked = await createCard(board.id, account.cookie, { title: 'Already done', done: true });
    expect(checked.statusCode).toBe(201);
    expect(checked.json<{ done: boolean }>().done).toBe(true);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    const cards = state.json<{ cards: { title: string; done: boolean }[] }>().cards;
    expect(cards.find((card) => card.title === 'Plain')?.done).toBe(false);
    expect(cards.find((card) => card.title === 'Already done')?.done).toBe(true);
  });

  it('checks and reopens a card in place, without touching its column, tags or deadline', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const created = await createCard(board.id, account.cookie, {
      title: 'Finish the modal',
      tags: ['ui'],
      due_at: '2026-12-24',
      assignee: 'alice',
    });
    const card = created.json<{ id: string; column_id: string }>();

    const checked = await patchCard(card.id, account.cookie, { done: true });
    expect(checked.statusCode).toBe(200);
    const checkedBody = checked.json<{
      done: boolean;
      column_id: string;
      tags: string[];
      due_at: string;
      assignee: string;
    }>();
    expect(checkedBody.done).toBe(true);
    expect(checkedBody.column_id).toBe(card.column_id);
    expect(checkedBody.tags).toEqual(['ui']);
    expect(checkedBody.due_at.slice(0, 10)).toBe('2026-12-24');
    expect(checkedBody.assignee).toBe('alice');

    const reopened = await patchCard(card.id, account.cookie, { done: false });
    expect(reopened.json<{ done: boolean }>().done).toBe(false);
  });

  it('refuses a non-boolean and keeps expected_updated_at conflict detection working', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = (await createCard(board.id, account.cookie, { title: 'Guarded' })).json<{
      id: string;
      updated_at: string;
    }>();

    const invalid = await patchCard(card.id, account.cookie, { done: 'yes' });
    expect(invalid.statusCode).toBe(400);

    const stale = await patchCard(card.id, account.cookie, {
      done: true,
      expected_updated_at: '2000-01-01T00:00:00.000Z',
    });
    expect(stale.statusCode).toBe(409);
  });

  it('exports the flag as a GFM task list item', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { name: 'Tasks' });
    const open = (await createCard(board.id, account.cookie, { title: 'Open item' })).json<{ id: string }>();
    await createCard(board.id, account.cookie, { title: 'Closed item', done: true });

    const md = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { cookie: account.cookie },
    });
    expect(md.body).toContain('- [ ] Open item');
    expect(md.body).toContain('- [x] Closed item');

    // Round-trip: the JSON export carries the flag, so a restore keeps it.
    await patchCard(open.id, account.cookie, { done: true });
    const json = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.json`,
      headers: { cookie: account.cookie },
    });
    const cards = json.json<{ cards: { title: string; done: boolean }[] }>().cards;
    expect(cards.every((card) => card.done)).toBe(true);
  });

  it('bulk-creates cards with the flag set', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards/bulk`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do', lines: ['one', 'two'] },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ cards: { done: boolean }[] }>().cards.every((card) => card.done === false)).toBe(true);
  });
});

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean };

function payload(result: unknown): unknown {
  const text = (result as ToolResult).content.find((c) => c.type === 'text')?.text;
  return text ? JSON.parse(text) : null;
}

describe('card done flag (MCP)', () => {
  it('sets done through update_card and reports it in get_board', async () => {
    const app2 = await makeApp();
    await app2.listen({ port: 0, host: '127.0.0.1' });
    const address = app2.server.address();
    if (!address || typeof address === 'string') throw new Error('no listen address');
    const base = `http://127.0.0.1:${address.port}`;

    const account = await signup(app2);
    const board = await createBoard(app2, account);
    const created = await app2.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do', title: 'Agent task' },
    });
    expect(created.statusCode).toBe(201);

    const { plaintext } = await issueAccountKey(app2.prisma, account.id);
    const client = new Client({ name: 'klui-done-test', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${plaintext}` } },
    });
    await client.connect(transport);

    try {
      const cardId = created.json<{ id: string }>().id;
      const updated = await client.callTool({
        name: 'update_card',
        arguments: { board: board.id, card_id: cardId, done: true },
      });
      expect((payload(updated) as { done: boolean }).done).toBe(true);

      const listing = await client.callTool({ name: 'get_board', arguments: { board: board.id } });
      const boardPayload = payload(listing) as { cards: { id: string; done: boolean }[] };
      expect(boardPayload.cards.find((item) => item.id === cardId)?.done).toBe(true);

      const reopened = await client.callTool({
        name: 'update_card',
        arguments: { board: board.id, card_id: cardId, done: false },
      });
      expect((payload(reopened) as { done: boolean }).done).toBe(false);
    } finally {
      await client.close().catch(() => undefined);
      await app2.close();
    }
  }, 30_000);
});
