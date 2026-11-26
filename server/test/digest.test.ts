import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';
import { issueBoardKey } from '../src/services/board-keys.js';
import {
  buildDigest,
  digestIsEmpty,
  type DigestCard,
  type DigestEventRow,
} from '../src/services/digest/index.js';
import { deliverDigest, runDigestPass, smtpConfigured } from '../src/services/digest/index.js';
import { runSweep } from '../src/services/lifecycle.js';

let app: FastifyInstance;

beforeAll(async () => {
  for (const name of [
    'KLUI_SMTP_HOST',
    'KLUI_SMTP_PORT',
    'KLUI_SMTP_USER',
    'KLUI_SMTP_PASS',
    'KLUI_SMTP_FROM',
  ]) {
    delete process.env[name];
  }
  app = await makeApp();
});

afterAll(async () => {
  delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
  await app.close();
});

interface Received {
  method: string;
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
      received.push({ method: req.method ?? '', headers: req.headers, body });
      const status = statuses.length > 0 ? (statuses.shift() as number) : 200;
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

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map((part) => Number.parseInt(part, 10));
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function event(
  id: number,
  type: string,
  actor_kind: 'human' | 'agent' | null,
  actor_label: string | null,
  payload: Record<string, unknown>,
  board_id = 'board-1',
): DigestEventRow {
  return {
    id,
    board_id,
    type,
    payload,
    created_at: new Date(),
    actor_kind,
    actor_label,
    actor_user_id: actor_kind === 'agent' ? null : 'user-1',
  };
}

function card(
  id: string,
  title: string,
  assignee: string | null,
  due_at: Date | null,
  column_id = 'col-todo',
): DigestCard {
  return { id, board_id: 'board-1', title, assignee, due_at, column_id, updated_at: new Date() };
}

describe('event attribution', () => {
  it('persists human/agent actor per credential type on create, update and move', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);

    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: owner.cookie },
      payload: { title: 'attributed', column: 'To Do' },
    });
    expect(created.statusCode).toBe(201);
    const cardId = created.json<{ id: string }>().id;

    const boardKey = await issueBoardKey(app.prisma, board.id, owner.id, { level: 'rw', label: 'agent' });
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cards/${cardId}`,
      headers: { authorization: `Bearer ${boardKey.plaintext}` },
      payload: { title: 'attributed v2' },
    });
    expect(updated.statusCode).toBe(200);

    const accountKey = await issueAccountKey(app.prisma, owner.id);
    const moved = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${cardId}/move`,
      headers: { authorization: `Bearer ${accountKey.plaintext}` },
      payload: { column: 'Done' },
    });
    expect(moved.statusCode).toBe(200);

    const rows = await app.prisma.event.findMany({
      where: { board_id: board.id },
      orderBy: { id: 'asc' },
    });
    const byType = (type: string) => rows.find((row) => row.type === type)!;

    expect(byType('card.created')).toMatchObject({
      actor_kind: 'human',
      actor_label: owner.username,
      actor_user_id: owner.id,
    });
    expect(byType('card.updated')).toMatchObject({
      actor_kind: 'agent',
      actor_label: `board-key:${boardKey.plaintext.slice(-4)}`,
      actor_user_id: null,
    });
    expect(byType('card.moved')).toMatchObject({
      actor_kind: 'agent',
      actor_label: `account-key:${accountKey.plaintext.slice(-4)}`,
      actor_user_id: owner.id,
    });
  });
});

describe('digest builder', () => {
  const now = new Date();
  const today = localDateKey(now);
  const yesterday = addDays(today, -5);
  const recentCard = 'card-recent';
  const cards: DigestCard[] = [
    card('card-overdue', 'Ship the release', 'alice', new Date(`${yesterday}T00:00:00.000Z`)),
    card('card-today', 'Review the PR', 'alice', new Date(`${today}T00:00:00.000Z`)),
    card('card-tomorrow', 'Plan tomorrow', 'alice', new Date(`${addDays(today, 1)}T00:00:00.000Z`)),
    card(recentCard, 'Fresh assignment', 'alice', null),
    card('card-other', 'Not mine', 'bob', new Date(`${today}T00:00:00.000Z`)),
  ];
  const events: DigestEventRow[] = [
    event(1, 'card.created', 'agent', 'board-key:abcd', {
      card: { id: 'card-ship', title: 'Ship it', column_id: 'col-todo', assignee: 'bob' },
    }),
    event(2, 'card.moved', 'agent', 'board-key:abcd', {
      card: { id: 'card-ship', title: 'Ship it', column_id: 'col-done', assignee: 'bob' },
    }),
    event(3, 'comment.created', 'agent', 'board-key:abcd', {
      card_id: 'card-ship',
      comment: { id: 'c1', body: 'done' },
    }),
    event(4, 'card.created', 'human', 'alice', {
      card: { id: 'card-review', title: 'Review', column_id: 'col-todo', assignee: 'alice' },
    }),
    event(5, 'board.updated', null, null, { mode: 'rw' }),
    event(6, 'card.created', 'human', 'alice', {
      card: { id: recentCard, title: 'Fresh assignment', column_id: 'col-todo', assignee: 'alice' },
    }),
  ];
  const boards = [
    {
      id: 'board-1',
      name: 'Launch',
      columns: [
        { id: 'col-todo', name: 'To Do' },
        { id: 'col-done', name: 'Done' },
      ],
    },
  ];

  it('groups by actor, explains moves and orders priority overdue → today → tomorrow → recent', () => {
    const digest = buildDigest({
      user: { id: 'user-1', username: 'alice' },
      boards,
      events,
      cards,
      window_start: new Date(now.getTime() - 24 * 3600_000),
      now,
    });

    expect(digest.agents_did).toHaveLength(1);
    expect(digest.agents_did[0]).toMatchObject({ actor: 'board-key:abcd', kind: 'agent', count: 3 });
    expect(digest.agents_did[0]!.lines).toEqual([
      'created card "Ship it" in To Do',
      'moved "Ship it" To Do → Done',
      'commented on "Ship it"',
    ]);

    expect(digest.humans_did[0]).toMatchObject({ actor: 'alice', kind: 'human', count: 2 });

    expect(digest.your_priority.map((item) => item.card_id)).toEqual([
      'card-overdue',
      'card-today',
      'card-tomorrow',
      recentCard,
    ]);
    expect(digest.your_priority[0]).toMatchObject({ reason: 'overdue', days_late: 5, column: 'To Do' });
    expect(digest.your_priority[1]!.reason).toBe('due_today');
    expect(digest.your_priority[2]!.reason).toBe('tomorrow');
    expect(digest.your_priority[3]!.reason).toBe('recent');
    expect(digest.your_priority.some((item) => item.card_id === 'card-other')).toBe(false);
  });

  it('treats an empty board as empty (nothing to deliver)', () => {
    const digest = buildDigest({
      user: { id: 'user-1', username: 'alice' },
      boards,
      events: [],
      cards: [],
      window_start: new Date(now.getTime() - 24 * 3600_000),
      now,
    });
    expect(digestIsEmpty(digest)).toBe(true);
  });
});

describe('digest delivery', () => {
  it('never sends an empty digest', async () => {
    const digest = buildDigest({
      user: { id: 'user-1', username: 'alice' },
      boards: [],
      events: [],
      cards: [],
      window_start: new Date(Date.now() - 3600_000),
      now: new Date(),
    });
    const result = await deliverDigest({
      digest,
      user_id: 'user-1',
      webhook_url: null,
      email: 'a@example.com',
    });
    expect(result).toEqual({ delivered: [], errors: [] });
    expect(smtpConfigured()).toBe(false);
  });

  it('posts digest.daily to the webhook once with an X-Klui-Event-Id', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const receiver = await startReceiver();
    try {
      const now = new Date();
      const digest = buildDigest({
        user: { id: 'user-1', username: 'alice' },
        boards: [{ id: 'board-1', name: 'Launch', columns: [{ id: 'col-todo', name: 'To Do' }] }],
        events: [
          event(1, 'card.created', 'agent', 'account-key:beef', {
            card: { id: 'card-1', title: 'Delivered', column_id: 'col-todo' },
          }),
        ],
        cards: [],
        window_start: new Date(now.getTime() - 24 * 3600_000),
        now,
      });
      const result = await deliverDigest({
        digest,
        user_id: 'user-1',
        webhook_url: receiver.url,
        email: null,
      });
      expect(result).toEqual({ delivered: ['webhook'], errors: [] });
      expect(receiver.received).toHaveLength(1);
      const sent = receiver.received[0]!;
      expect(sent.method).toBe('POST');
      expect(sent.headers['x-klui-event-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(sent.body).toMatchObject({
        type: 'digest.daily',
        user_id: 'user-1',
        date: localDateKey(now),
        digest: { agents_did: [{ actor: 'account-key:beef' }] },
      });
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });

  it('skips without crashing and logs once when SMTP is absent and no webhook is set', async () => {
    await app.prisma.digestPref.updateMany({ data: { enabled: false } });
    const owner = await signup(app);
    const now = new Date();
    await app.prisma.digestPref.create({
      data: { user_id: owner.id, enabled: true, hour: now.getHours(), webhook_url: null },
    });
    const logs: string[] = [];
    const result = await runDigestPass(now, app.prisma, {
      info: (_obj, msg) => logs.push(msg ?? ''),
      warn: () => undefined,
      error: () => undefined,
    });
    expect(result).toMatchObject({ sent: 0, skipped: 1, failed: 0 });
    expect(logs.filter((line) => line.includes('no delivery channel'))).toHaveLength(1);
  });
});

describe('digest preferences API', () => {
  it('GET defaults OFF; PATCH round-trips; invalid hour and http webhook are 400', async () => {
    delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    const account = await signup(app);
    const get = await app.inject({
      method: 'GET',
      url: '/api/v1/me/digest',
      headers: { cookie: account.cookie },
    });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toEqual({
      enabled: false,
      hour: 8,
      webhook_url: null,
      email_ready: false,
      last_digest_at: null,
    });

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/digest',
      headers: { cookie: account.cookie },
      payload: { enabled: true, hour: 7, webhook_url: 'https://example.com/hook' },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json()).toMatchObject({ enabled: true, hour: 7, webhook_url: 'https://example.com/hook' });

    const badHour = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/digest',
      headers: { cookie: account.cookie },
      payload: { hour: 24 },
    });
    expect(badHour.statusCode).toBe(400);

    const badUrl = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/digest',
      headers: { cookie: account.cookie },
      payload: { webhook_url: 'http://example.com/hook' },
    });
    expect(badUrl.statusCode).toBe(400);
    expect(badUrl.json()).toEqual({
      error: 'bad_request',
      hint: 'webhook URL must be a public https:// endpoint',
    });

    const cleared = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/digest',
      headers: { cookie: account.cookie },
      payload: { webhook_url: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json<{ webhook_url: string | null }>().webhook_url).toBeNull();
  });

  it('POST /me/digest/test delivers now without moving last_digest_at', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const receiver = await startReceiver();
    try {
      const account = await signup(app);
      const board = await createBoard(app, account);
      await app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { cookie: account.cookie },
        payload: { title: 'test digest activity', column: 'To Do' },
      });
      const patch = await app.inject({
        method: 'PATCH',
        url: '/api/v1/me/digest',
        headers: { cookie: account.cookie },
        payload: { enabled: true, webhook_url: receiver.url },
      });
      expect(patch.statusCode).toBe(200);

      const tested = await app.inject({
        method: 'POST',
        url: '/api/v1/me/digest/test',
        headers: { cookie: account.cookie },
      });
      expect(tested.statusCode).toBe(200);
      expect(tested.json()).toEqual({ delivered: ['webhook'] });
      expect(receiver.received).toHaveLength(1);

      const after = await app.inject({
        method: 'GET',
        url: '/api/v1/me/digest',
        headers: { cookie: account.cookie },
      });
      expect(after.json<{ last_digest_at: string | null }>().last_digest_at).toBeNull();
      await app.prisma.digestPref.update({ where: { user_id: account.id }, data: { enabled: false } });
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });
});

describe('digest sweeper', () => {
  it('fires only in the matching hour and never re-delivers in the same hour slot', async () => {
    process.env.KLUI_WEBHOOK_ALLOW_PRIVATE = '1';
    const receiver = await startReceiver();
    try {
      await app.prisma.digestPref.updateMany({ data: { enabled: false } });
      const account = await signup(app);
      const board = await createBoard(app, account);
      const now = new Date(Date.now() + 1000);
      await app.prisma.digestPref.create({
        data: {
          user_id: account.id,
          enabled: true,
          hour: (now.getHours() + 1) % 24,
          webhook_url: receiver.url,
        },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { cookie: account.cookie },
        payload: { title: 'not this hour', column: 'To Do' },
      });

      const wrongHour = await runSweep(now, app.prisma);
      expect(wrongHour.digests.sent).toBe(0);
      expect(receiver.received).toHaveLength(0);

      await app.prisma.digestPref.update({
        where: { user_id: account.id },
        data: { hour: now.getHours() },
      });
      const first = await runSweep(now, app.prisma);
      expect(first.digests.sent).toBe(1);
      expect(receiver.received).toHaveLength(1);
      const stamp = (await app.prisma.digestPref.findUnique({ where: { user_id: account.id } }))
        ?.last_digest_at;
      expect(stamp).not.toBeNull();

      const second = await runSweep(now, app.prisma);
      expect(second.digests.sent).toBe(0);
      expect(receiver.received).toHaveLength(1);

      const stored = await app.prisma.digestPref.findUnique({ where: { user_id: account.id } });
      expect(stored?.last_digest_at?.toISOString()).toBe(stamp?.toISOString());
      await app.prisma.digestPref.update({ where: { user_id: account.id }, data: { enabled: false } });
    } finally {
      await receiver.close();
      delete process.env.KLUI_WEBHOOK_ALLOW_PRIVATE;
    }
  });
});
