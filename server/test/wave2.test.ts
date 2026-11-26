/**
 * Wave 2 acceptance: MCP parity (create_board / bulk_create_cards /
 * rename_column / delete_column), conflict-safe card updates (expected_updated_at),
 * board templates and the per-board outbound webhook.
 */
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createBoard, makeApp, signup, unique } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';
import { defaultTagColor } from '../src/services/tags.js';

let app: FastifyInstance;
let base: string;
const clients: Client[] = [];

beforeAll(async () => {
  delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
  app = await makeApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('no listen address');
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
  for (const client of clients) await client.close().catch(() => undefined);
  await app.close();
});

async function mcpClient(key: string): Promise<Client> {
  const client = new Client({ name: 'klui-wave2-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${key}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean };

function payload(result: unknown): unknown {
  const text = (result as ToolResult).content.find((c) => c.type === 'text')?.text;
  return text ? JSON.parse(text) : null;
}

async function mcpFor(app: FastifyInstance, accountId: string): Promise<Client> {
  const { plaintext } = await issueAccountKey(app.prisma, accountId);
  return mcpClient(plaintext);
}

async function stateCard(app: FastifyInstance, cookie: string, boardId: string, cardId: string) {
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/boards/${boardId}/state`,
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
  return res
    .json<{ cards: { id: string; title: string; updated_at: string }[] }>()
    .cards.find((c) => c.id === cardId)!;
}

function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error('wait timed out'));
      }
    }, 20);
  });
}

interface Received {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: unknown;
}

interface Receiver {
  url: string;
  received: Received[];
  close: () => Promise<void>;
}

async function startReceiver(statuses: number[] = []): Promise<Receiver> {
  const received: Received[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let body: unknown = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        body = raw;
      }
      received.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      const status = statuses.length > 0 ? (statuses.shift() as number) : 200;
      if (status < 0) {
        req.socket.destroy();
        return;
      }
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: status < 400 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('receiver did not bind');
  return {
    url: `http://127.0.0.1:${address.port}`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function putWebhook(boardId: string, cookie: string, url: string) {
  return app.inject({
    method: 'PUT',
    url: `/api/v1/boards/${boardId}/webhook`,
    headers: { cookie },
    payload: { url },
  });
}

async function createCardRest(boardId: string, cookie: string, title: string) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload: { title, column: 'To Do' },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ id: string }>();
}

describe('W-A MCP parity', () => {
  it("create_board creates a board owned by the key's account and review template seeds columns + tag", async () => {
    const account = await signup(app);
    const client = await mcpFor(app, account.id);
    const name = `MCP board ${unique('b')}`;

    const result = (await client.callTool({
      name: 'create_board',
      arguments: { name, members: ['alice', 'bob'], archive_after_days: 20, template: 'review' },
    })) as ToolResult;
    expect(result.isError).toBeFalsy();
    const board = payload(result) as {
      id: string;
      name: string;
      role: string;
      columns: { name: string }[];
      member_names: { name: string }[];
    };
    expect(board.name).toBe(name);
    expect(board.role).toBe('creator');
    expect(board.columns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Review', 'Done']);
    expect(board.member_names.map((m) => m.name)).toEqual(['alice', 'bob']);

    const stored = await app.prisma.board.findUnique({ where: { id: board.id }, include: { columns: true } });
    expect(stored?.owner_id).toBe(account.id);
    expect(stored?.archive_after_days).toBe(20);
    expect(stored?.columns).toHaveLength(4);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<{ tag_colors: { name: string; color: string }[] }>().tag_colors).toContainEqual({
      name: 'review',
      color: defaultTagColor('review'),
    });

    const list = (await client.callTool({ name: 'list_boards', arguments: {} })) as ToolResult;
    expect((payload(list) as { id: string }[]).map((b) => b.id)).toContain(board.id);
  });

  it('REST POST /boards: review seeds its preset, classic stays the default, blank seeds zero columns', async () => {
    const account = await signup(app);
    const review = await createBoard(app, account, { template: 'review' });
    expect((review.body.columns as { name: string }[]).map((c) => c.name)).toEqual([
      'To Do',
      'In Progress',
      'Review',
      'Done',
    ]);

    const classic = await createBoard(app, account, {});
    expect((classic.body.columns as { name: string }[]).map((c) => c.name)).toEqual([
      'To Do',
      'In Progress',
      'Done',
    ]);

    const blank = await createBoard(app, account, { template: 'blank' });
    expect(blank.body.columns as unknown[]).toEqual([]);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${blank.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<{ columns: unknown[]; tag_colors: { name: string }[] }>().columns).toEqual([]);
    expect(state.json<{ tag_colors: { name: string }[] }>().tag_colors).toEqual([]);
  });

  it('MCP create_board accepts the blank template', async () => {
    const account = await signup(app);
    const client = await mcpFor(app, account.id);

    const result = (await client.callTool({
      name: 'create_board',
      arguments: { name: `Blank board ${unique('b')}`, members: ['solo'], template: 'blank' },
    })) as ToolResult;
    expect(result.isError).toBeFalsy();
    const board = payload(result) as { id: string; columns: { name: string }[] };
    expect(board.columns).toEqual([]);
  });

  it('bulk_create_cards writes rich items into the chosen column; more than 100 is a tool error', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const client = await mcpFor(app, account.id);

    const result = (await client.callTool({
      name: 'bulk_create_cards',
      arguments: {
        board: board.id,
        column: 'In Progress',
        items: [
          { title: 'one', description: 'first', tags: ['api'], due_at: '2026-11-02', assignee: 'alice' },
          { title: 'two', tags: ['ui'] },
        ],
      },
    })) as ToolResult;
    expect(result.isError).toBeFalsy();
    const cards = (
      payload(result) as {
        cards: { id: string; title: string; column_id: string; tags: string[]; due_at: string }[];
      }
    ).cards;
    expect(cards.map((c) => c.title)).toEqual(['one', 'two']);

    const columns = (await client.callTool({
      name: 'get_board',
      arguments: { board: board.id },
    })) as ToolResult;
    const progress = (payload(columns) as { columns: { id: string; name: string }[] }).columns.find(
      (c) => c.name === 'In Progress',
    )!;
    expect(cards.every((c) => c.column_id === progress.id)).toBe(true);
    expect(cards[0].tags).toEqual(['api']);
    expect(cards[0].due_at).toBe('2026-11-02T00:00:00.000Z');

    const stored = await app.prisma.card.findUnique({ where: { id: cards[0].id } });
    expect(stored).toMatchObject({ description: 'first', assignee: 'alice', tags: ['api'] });

    const tooMany = (await client.callTool({
      name: 'bulk_create_cards',
      arguments: {
        board: board.id,
        items: Array.from({ length: 101 }, (_, i) => ({ title: `line ${i}` })),
      },
    })) as ToolResult;
    expect(tooMany.isError).toBe(true);
  });

  it('rename_column and delete_column reuse the column services, including the last-column guard', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const client = await mcpFor(app, account.id);

    const renamed = (await client.callTool({
      name: 'rename_column',
      arguments: { board: board.id, column: 'To Do', name: 'Backlog' },
    })) as ToolResult;
    expect(renamed.isError).toBeFalsy();
    expect(payload(renamed)).toMatchObject({ name: 'Backlog' });
    expect(
      await app.prisma.column.findFirst({ where: { board_id: board.id, name: 'Backlog' } }),
    ).not.toBeNull();

    const duplicate = (await client.callTool({
      name: 'rename_column',
      arguments: { board: board.id, column: 'Backlog', name: 'Done' },
    })) as ToolResult;
    expect(duplicate.isError).toBe(true);
    expect((payload(duplicate) as { error: string }).error).toBe('conflict');

    const deleted = (await client.callTool({
      name: 'delete_column',
      arguments: { board: board.id, column: 'In Progress' },
    })) as ToolResult;
    expect(deleted.isError).toBeFalsy();
    expect(
      await app.prisma.column.findFirst({ where: { board_id: board.id, name: 'In Progress' } }),
    ).toBeNull();

    await client.callTool({ name: 'delete_column', arguments: { board: board.id, column: 'Done' } });
    const last = (await client.callTool({
      name: 'delete_column',
      arguments: { board: board.id, column: 'Backlog' },
    })) as ToolResult;
    expect(last.isError).toBe(true);
    expect(payload(last)).toMatchObject({ error: 'conflict' });
    expect((payload(last) as { hint: string }).hint).toContain('at least one column');
  });
});

describe('W-B conflict-safe updates', () => {
  it('PATCH honours expected_updated_at: match 200, stale 409 + hint, absent LWW', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCardRest(board.id, account.cookie, 'Guarded');

    const fresh = await stateCard(app, account.cookie, board.id, card.id);
    const ok = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { title: 'Guarded v2', expected_updated_at: fresh.updated_at },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<{ title: string }>().title).toBe('Guarded v2');

    const afterFirst = await stateCard(app, account.cookie, board.id, card.id);
    const stale = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { title: 'stale write', expected_updated_at: fresh.updated_at },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      error: 'conflict',
      hint: 'the card changed since you fetched it (last-write-wins refused) — re-fetch GET /state and re-apply your edit',
    });

    const noop = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { expected_updated_at: afterFirst.updated_at },
    });
    expect(noop.statusCode).toBe(400);

    const lww = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${card.id}`,
      headers: { cookie: account.cookie },
      payload: { title: 'lww write' },
    });
    expect(lww.statusCode).toBe(200);
    expect(lww.json<{ title: string }>().title).toBe('lww write');
    expect(afterFirst.updated_at).not.toBe(fresh.updated_at);
  });

  it('two concurrent PATCHes with the same token: exactly one wins', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCardRest(board.id, account.cookie, 'Race');
    const token = (await stateCard(app, account.cookie, board.id, card.id)).updated_at;

    const patch = (title: string) =>
      app.inject({
        method: 'PATCH',
        url: `/api/v1/cards/${card.id}`,
        headers: { cookie: account.cookie },
        payload: { title, expected_updated_at: token },
      });
    const [a, b] = await Promise.all([patch('race a'), patch('race b')]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);

    const stored = await app.prisma.card.findUniqueOrThrow({ where: { id: card.id } });
    const winner = a.statusCode === 200 ? 'race a' : 'race b';
    expect(stored.title).toBe(winner);
  });

  it('MCP update_card surfaces a stale expected_updated_at as a conflict tool error', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const client = await mcpFor(app, account.id);

    const created = (await client.callTool({
      name: 'create_card',
      arguments: { board: board.id, title: 'MCP guarded' },
    })) as ToolResult;
    const card = payload(created) as { id: string; updated_at: string };

    const ok = (await client.callTool({
      name: 'update_card',
      arguments: { board: board.id, card_id: card.id, title: 'MCP v2', expected_updated_at: card.updated_at },
    })) as ToolResult;
    expect(ok.isError).toBeFalsy();

    const stale = (await client.callTool({
      name: 'update_card',
      arguments: {
        board: board.id,
        card_id: card.id,
        title: 'MCP stale',
        expected_updated_at: card.updated_at,
      },
    })) as ToolResult;
    expect(stale.isError).toBe(true);
    expect(payload(stale)).toEqual({
      error: 'conflict',
      hint: 'the card changed since you fetched it (last-write-wins refused) — re-fetch GET /state and re-apply your edit',
    });
  });
});

describe('W-D outbound webhook', () => {
  it('PUT/GET/DELETE manage one webhook per board with metadata', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/boards/${board.id}/webhook`,
          headers: { cookie: account.cookie },
        })
      ).json(),
    ).toEqual({ webhook: null });

    const put = await putWebhook(board.id, account.cookie, 'https://example.com/hook');
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({
      url: 'https://example.com/hook',
      last_delivery_at: null,
      last_status: null,
    });

    const get = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/webhook`,
      headers: { cookie: account.cookie },
    });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toMatchObject({
      url: 'https://example.com/hook',
      last_delivery_at: null,
      last_status: null,
    });
    expect(get.json<{ created_at: string }>().created_at).toBeTypeOf('string');

    const replaced = await putWebhook(board.id, account.cookie, 'https://example.org/replaced');
    expect(replaced.json<{ url: string }>().url).toBe('https://example.org/replaced');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/boards/${board.id}/webhook`,
      headers: { cookie: account.cookie },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ revoked: true });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/boards/${board.id}/webhook`,
          headers: { cookie: account.cookie },
        })
      ).json(),
    ).toEqual({ webhook: null });
  });

  it('rejects http://, localhost and private hosts but accepts a public https URL', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);

    for (const url of [
      'http://example.com/hook',
      'http://localhost:9/hook',
      'https://127.0.0.1:9/hook',
      'https://localhost./hook',
      'https://[::1]/hook',
      'https://[::ffff:127.0.0.1]/hook',
      'https://100.64.0.1/hook',
    ]) {
      const res = await putWebhook(board.id, account.cookie, url);
      expect(res.statusCode, url).toBe(400);
      expect(res.json()).toEqual({
        error: 'bad_request',
        hint: 'webhook URL must be a public https:// endpoint',
      });
    }

    expect((await putWebhook(board.id, account.cookie, 'https://example.com/hook')).statusCode).toBe(200);
  });

  it('delivers card.created with body + headers, retries a 5xx once, and reports status', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const account = await signup(app);
    const board = await createBoard(app, account);
    const receiver = await startReceiver([500, 200]);
    try {
      expect((await putWebhook(board.id, account.cookie, receiver.url)).statusCode).toBe(200);
      await createCardRest(board.id, account.cookie, 'delivered');

      await waitFor(() => receiver.received.length >= 2);
      const first = receiver.received[0];
      expect(first.method).toBe('POST');
      expect(first.headers['content-type']).toContain('application/json');
      expect(first.headers['x-klui-board']).toBe(board.id);
      expect(String(first.headers['x-klui-event-id'])).toMatch(/^\d+$/);
      expect(first.body).toMatchObject({
        board_id: board.id,
        event: { type: 'card.created', payload: { card: { title: 'delivered' } } },
        idempotency_key: String(first.headers['x-klui-event-id']),
      });

      let metadata = { last_status: null as number | null, last_delivery_at: null as string | null };
      for (let i = 0; i < 100; i++) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/boards/${board.id}/webhook`,
          headers: { cookie: account.cookie },
        });
        metadata = res.json<typeof metadata>();
        if (metadata.last_status !== null) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(metadata.last_status).toBe(200);
      expect(metadata.last_delivery_at).toBeTypeOf('string');
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });

  it('records a failed delivery as 5xx after exactly one retry', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const account = await signup(app);
    const board = await createBoard(app, account);
    const receiver = await startReceiver([503, 503]);
    try {
      await putWebhook(board.id, account.cookie, receiver.url);
      await createCardRest(board.id, account.cookie, 'failed');

      await waitFor(() => receiver.received.length >= 2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(receiver.received).toHaveLength(2);

      let metadata = { last_status: null as number | null };
      for (let i = 0; i < 100; i++) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/boards/${board.id}/webhook`,
          headers: { cookie: account.cookie },
        });
        metadata = res.json<typeof metadata>();
        if (metadata.last_status !== null) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(metadata.last_status).toBe(503);
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });

  it('records a network failure as status 0 after one retry', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const account = await signup(app);
    const board = await createBoard(app, account);
    const receiver = await startReceiver([-1, -1]);
    try {
      await putWebhook(board.id, account.cookie, receiver.url);
      await createCardRest(board.id, account.cookie, 'network failure');
      await waitFor(() => receiver.received.length >= 2);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(receiver.received).toHaveLength(2);

      let metadata = { last_status: null as number | null };
      for (let i = 0; i < 100; i++) {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/boards/${board.id}/webhook`,
          headers: { cookie: account.cookie },
        });
        metadata = res.json<typeof metadata>();
        if (metadata.last_status !== null) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(metadata.last_status).toBe(0);
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });

  it('DELETE stops deliveries', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const account = await signup(app);
    const board = await createBoard(app, account);
    const receiver = await startReceiver();
    try {
      await putWebhook(board.id, account.cookie, receiver.url);
      await createCardRest(board.id, account.cookie, 'before delete');
      await waitFor(() => receiver.received.length >= 1);

      await app.inject({
        method: 'DELETE',
        url: `/api/v1/boards/${board.id}/webhook`,
        headers: { cookie: account.cookie },
      });
      const before = receiver.received.length;
      await createCardRest(board.id, account.cookie, 'after delete');
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(receiver.received).toHaveLength(before);
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });
});
