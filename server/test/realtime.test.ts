import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';

let app: FastifyInstance;
let base: string;

beforeAll(async () => {
  process.env.KLUI_SSE_KEEPALIVE_MS = '50';
  process.env.KLUI_SSE_VALIDATE_MS = '100';
  app = await makeApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('no listen address');
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app.close();
});

interface SseFrame {
  id?: number;
  type?: string;
  data?: unknown;
  comment?: string;
}

interface SseClient {
  frames: SseFrame[];
  comments: string[];
  waitFor: (predicate: (frame: SseFrame) => boolean, timeoutMs?: number) => Promise<SseFrame>;
  closed: Promise<void>;
  close: () => void;
}

async function openSse(path: string, headers: Record<string, string>): Promise<SseClient> {
  const controller = new AbortController();
  const res = await fetch(`${base}${path}`, { headers, signal: controller.signal });
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const frames: SseFrame[] = [];
  const comments: string[] = [];
  const waiters: { predicate: (frame: SseFrame) => boolean; resolve: (frame: SseFrame) => void }[] = [];
  let buffer = '';

  const pump = (async () => {
    try {
      while (true) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf('\n\n');
        while (index >= 0) {
          const raw = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          if (raw.startsWith(':')) {
            comments.push(raw);
          } else if (raw.trim()) {
            const frame: SseFrame = {};
            for (const line of raw.split('\n')) {
              if (line.startsWith('id: ')) frame.id = Number(line.slice(4));
              else if (line.startsWith('event: ')) frame.type = line.slice(7);
              else if (line.startsWith('data: ')) frame.data = JSON.parse(line.slice(6));
            }
            frames.push(frame);
            for (let i = waiters.length - 1; i >= 0; i--) {
              if (waiters[i].predicate(frame)) {
                waiters[i].resolve(frame);
                waiters.splice(i, 1);
              }
            }
          }
          index = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // aborted
    } finally {
      /* stream ended */
    }
  })();

  return {
    frames,
    comments,
    waitFor(predicate, timeoutMs = 4000) {
      const existing = frames.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SSE wait timed out')), timeoutMs);
        waiters.push({
          predicate,
          resolve: (frame) => {
            clearTimeout(timer);
            resolve(frame);
          },
        });
      });
    },
    closed: pump,
    close() {
      controller.abort();
    },
  };
}

describe('SSE events', () => {
  it('fans card.created out to every subscriber', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const a = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });
    const b = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });
    await new Promise((resolve) => setTimeout(resolve, 50));

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'live card', column: 'To Do', tags: ['live'], due_at: '2026-11-02' },
    });
    expect(created.statusCode).toBe(201);

    for (const client of [a, b]) {
      const frame = await client.waitFor((f) => f.type === 'card.created');
      expect((frame.data as { card: { title: string; tags: string[]; due_at: string } }).card).toMatchObject({
        title: 'live card',
        tags: ['live'],
        due_at: '2026-11-02T00:00:00.000Z',
      });
    }
    a.close();
    b.close();
  });

  it('replays only events after Last-Event-ID', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const first = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });

    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'one', column: 'To Do' },
    });
    const seen = await first.waitFor((f) => f.type === 'card.created');
    expect(typeof seen.id).toBe('number');
    first.close();

    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'two', column: 'To Do' },
    });

    const replay = await openSse(`/api/v1/boards/${board.id}/events`, {
      cookie: account.cookie,
      'last-event-id': String(seen.id),
    });
    const frame = await replay.waitFor((f) => f.type === 'card.created');
    expect((frame.data as { card: { title: string } }).card.title).toBe('two');
    const titles = replay.frames
      .filter((f) => f.type === 'card.created')
      .map((f) => (f.data as { card: { title: string } }).card.title);
    expect(titles).toEqual(['two']);
    replay.close();
  });

  it('emits keepalive comments', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const client = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(client.comments.some((c) => c.includes('ping'))).toBe(true);
    client.close();
  });

  // Round-3: a cursor older than the retained window must trigger a full
  // refetch, never a partial replay that silently hides pruned events.
  it('emits snapshot.required when Last-Event-ID predates retention, with NO replay frames', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const seeded = await app.prisma.event.createMany({
      data: [
        { board_id: board.id, type: 'card.created', payload: { marker: 'e1' } },
        { board_id: board.id, type: 'card.created', payload: { marker: 'e2' } },
      ],
    });
    expect(seeded.count).toBe(2);
    const rows = await app.prisma.event.findMany({ where: { board_id: board.id }, orderBy: { id: 'asc' } });
    const pruned = rows[0]!.id; // pretend this one was already pruned by the cap
    await app.prisma.event.delete({ where: { id: pruned } });

    const client = await openSse(`/api/v1/boards/${board.id}/events`, {
      cookie: account.cookie,
      'last-event-id': String(pruned - 5),
    });
    const snapshot = await client.waitFor((f) => f.type === 'snapshot.required', 4000);
    expect((snapshot.data as { reason: string }).reason).toBe('cursor_older_than_retention');

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(client.frames.some((f) => f.type === 'card.created')).toBe(false);
    client.close();
  });
});

describe('presence removed (round-1)', () => {
  it('does not emit presence events on join or leave', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const a = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });
    const b = await openSse(`/api/v1/boards/${board.id}/events`, { cookie: account.cookie });
    await new Promise((resolve) => setTimeout(resolve, 150));
    a.close();
    await new Promise((resolve) => setTimeout(resolve, 150));
    b.close();
    expect([...a.frames, ...b.frames].some((f) => f.type === 'presence')).toBe(false);
  });
});

describe('Review Focus #3 — revoked connection closes SSE', () => {
  it('emits forbidden and closes the stream within the validation window', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'ro' } });
    const { plaintext } = await issueAccountKey(app.prisma, member.id);

    const client = await openSse(`/api/v1/boards/${board.id}/events`, {
      authorization: `Bearer ${plaintext}`,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    await app.prisma.connection.delete({
      where: { user_id_board_id: { user_id: member.id, board_id: board.id } },
    });

    const forbidden = await client.waitFor((f) => f.type === 'forbidden', 4000);
    expect((forbidden.data as { error: string }).error).toBe('forbidden');
    await client.closed;
    client.close();
  });

  it('closes the stream when the account key is regenerated', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const { plaintext } = await issueAccountKey(app.prisma, account.id);
    const client = await openSse(`/api/v1/boards/${board.id}/events`, {
      authorization: `Bearer ${plaintext}`,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    await app.inject({
      method: 'POST',
      url: '/api/v1/me/key/regenerate',
      headers: { cookie: account.cookie },
    });

    const forbidden = await client.waitFor((f) => f.type === 'forbidden', 4000);
    expect((forbidden.data as { error: string }).error).toBe('forbidden');
    await client.closed;
    client.close();
  });
});
