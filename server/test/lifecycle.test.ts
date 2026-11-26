import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { runSweep } from '../src/services/lifecycle.js';
import { bus } from '../src/realtime/bus.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function createCard(
  app: FastifyInstance,
  boardId: string,
  cookie: string,
  payload: Record<string, unknown>,
): Promise<{ id: string }> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload: { column: 'To Do', ...payload },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ id: string }>();
}

describe('lifecycle sweeper', () => {
  it('archives a board when archive_at is due and emits board.archived', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_after_days: 10 });
    const now = new Date('2027-01-01T12:00:00Z');
    await app.prisma.board.update({
      where: { id: board.id },
      data: { archive_at: new Date(now.getTime() - 1) },
    });

    const seen: string[] = [];
    const stop = bus.listen(board.id, (event) => seen.push(event.type));
    const result = await runSweep(now, app.prisma);
    stop();

    expect(result.archived).toBeGreaterThanOrEqual(1);
    expect(seen).toContain('board.archived');
    const stored = await app.prisma.board.findUnique({ where: { id: board.id } });
    expect(stored?.archived_at).not.toBeNull();

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<{ archived: boolean }>().archived).toBe(true);

    const write = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'nope', column: 'To Do' },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json<{ hint: string }>().hint.toLowerCase()).toContain('archived');
  });

  it('does nothing before archive_at, and is idempotent', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const now = new Date('2027-02-01T00:00:00Z');
    await app.prisma.board.update({
      where: { id: board.id },
      data: { archive_at: new Date(now.getTime() + 3600_000) },
    });

    await runSweep(now, app.prisma);
    expect((await app.prisma.board.findUnique({ where: { id: board.id } }))?.archived_at).toBeNull();

    await app.prisma.board.update({
      where: { id: board.id },
      data: { archive_at: new Date(now.getTime() - 1) },
    });
    await runSweep(now, app.prisma);
    const firstArchivedAt = (await app.prisma.board.findUnique({ where: { id: board.id } }))?.archived_at;
    expect(firstArchivedAt).not.toBeNull();
    await runSweep(now, app.prisma);
    const secondArchivedAt = (await app.prisma.board.findUnique({ where: { id: board.id } }))?.archived_at;
    expect(secondArchivedAt?.toISOString()).toBe(firstArchivedAt?.toISOString());
  });

  it('Review Focus #4: a custom date archives in UTC at 23:59:59, independent of server TZ', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_on: '2026-12-01' });
    expect(board.body.archive_at).toBe('2026-12-01T23:59:59.000Z');

    await runSweep(new Date('2026-12-01T23:59:58Z'), app.prisma);
    expect((await app.prisma.board.findUnique({ where: { id: board.id } }))?.archived_at).toBeNull();

    await runSweep(new Date('2026-12-02T00:14:59Z'), app.prisma);
    expect((await app.prisma.board.findUnique({ where: { id: board.id } }))?.archived_at).not.toBeNull();
  });

  it('purges exactly 30 days after archived_at, removing rows and relations', async () => {
    const account = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, account);
    const now = new Date('2027-03-01T00:00:00Z');
    await app.prisma.board.update({
      where: { id: board.id },
      data: { archived_at: new Date(now.getTime() - 30 * 86400_000) },
    });
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'ro' } });
    await app.prisma.event.create({ data: { board_id: board.id, type: 'card.created', payload: { x: 1 } } });

    const result = await runSweep(now, app.prisma);
    expect(result.purged).toBeGreaterThanOrEqual(1);
    expect(await app.prisma.board.findUnique({ where: { id: board.id } })).toBeNull();
    expect(await app.prisma.connection.count({ where: { board_id: board.id } })).toBe(0);
    expect(await app.prisma.event.count({ where: { board_id: board.id } })).toBe(0);
    expect(await app.prisma.card.count({ where: { board_id: board.id } })).toBe(0);
  });
});

describe('lifecycle REST', () => {
  it('archives a Never board on demand, blocks writes, then restores with a new preset', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_after_days: null });

    const archived = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/archive`,
      headers: { cookie: account.cookie },
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json<{ archived_at: string }>().archived_at).toBeTruthy();

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'no', column: 'To Do' },
    });
    expect(blocked.statusCode).toBe(403);

    const before = Date.now();
    const restored = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/restore`,
      headers: { cookie: account.cookie },
      payload: { archive_after_days: 10 },
    });
    expect(restored.statusCode).toBe(200);
    const body = restored.json<{
      archived_at: string | null;
      archive_at: string;
      archive_after_days: number;
    }>();
    expect(body.archived_at).toBeNull();
    expect(body.archive_after_days).toBe(10);
    expect(new Date(body.archive_at).getTime()).toBeGreaterThanOrEqual(before + 10 * 86400_000 - 2000);

    const write = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { title: 'works again', column: 'To Do' },
    });
    expect(write.statusCode).toBe(201);
  });

  it('Delete now purges the board immediately', async () => {
    const account = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, account);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'ro' } });
    await app.prisma.event.create({ data: { board_id: board.id, type: 'board.updated', payload: {} } });

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/v1/boards/${board.id}`,
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: true, id: board.id });
    expect(await app.prisma.board.findUnique({ where: { id: board.id } })).toBeNull();
    expect(await app.prisma.connection.count({ where: { board_id: board.id } })).toBe(0);
    expect(await app.prisma.event.count({ where: { board_id: board.id } })).toBe(0);
  });
});

describe('exports', () => {
  it('writes markdown with columns, tags, assignees and indented descriptions', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { name: 'Launch' });
    await createCard(app, board.id, account.cookie, {
      title: 'Set up repo',
      tags: ['infra', 'backend'],
      due_at: '2026-11-02',
      assignee: 'alice',
      description: 'line one\nline two',
    });
    await createCard(app, board.id, account.cookie, { title: 'Plain card' });

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/markdown');
    const md = res.body;
    expect(md).toContain('# Launch');
    expect(md).toContain('## To Do');
    expect(md).toContain('- [ ] **infra, backend** Set up repo — @[alice] — due 2026-11-02');
    expect(md).toContain('  line one');
    expect(md).toContain('  line two');
    expect(md).toContain('- [ ] Plain card');
  });

  it('export.json mirrors the /state payload plus the comments array', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await createCard(app, board.id, account.cookie, { title: 'json card', assignee: 'bob', tags: ['x'] });

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    const json = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.json`,
      headers: { cookie: account.cookie },
    });
    expect(json.statusCode).toBe(200);
    expect(json.json()).toEqual({ ...state.json<Record<string, unknown>>(), comments: [] });
  });

  it('keeps exports available while archived', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    await createCard(app, board.id, account.cookie, { title: 'archived card' });
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/archive`,
      headers: { cookie: account.cookie },
    });

    const md = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { cookie: account.cookie },
    });
    expect(md.statusCode).toBe(200);
    expect(md.body).toContain('archived card');
  });
});
