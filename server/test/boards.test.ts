import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup, unique } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

describe('boards', () => {
  it('creates a board with seeded columns and ordered member names', async () => {
    const account = await signup(app);
    const name = `Launch ${unique('b')}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards',
      headers: { cookie: account.cookie },
      payload: { name, members: ['alice', 'bob', 'carol'], archive_after_days: 20 },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{
      id: string;
      name: string;
      role: string;
      archived: boolean;
      share_url: string;
      columns: { name: string; position: number }[];
      member_names: { name: string; position: number }[];
    }>();
    expect(body.name).toBe(name);
    expect(body.role).toBe('creator');
    expect(body.share_url).toMatch(/^https?:\/\/.+\/b\/sl_[A-Za-z0-9]{22}$/);
    expect(body.archived).toBe(false);
    expect(body.columns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done']);
    expect(body.columns.map((c) => c.position)).toEqual([1024, 2048, 3072]);
    expect(body.member_names.map((m) => m.name)).toEqual(['alice', 'bob', 'carol']);
  });

  it('lists owned boards for the session credential with role creator', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { cookie: account.cookie },
    });
    expect(res.statusCode).toBe(200);
    const rows = res.json<{ id: string; role: string; archived: boolean }[]>();
    expect(rows.some((r) => r.id === board.id && r.role === 'creator')).toBe(true);
  });

  // Round-3: the dashboard needs share_url/archive_at/member_count — owned rows
  // carry all three, connected rows everything but share_url (creator-only).
  it('enriches dashboard rows: owned rows carry share_url, connected rows do not', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner, { archive_after_days: 10 });

    const own = await app.inject({ method: 'GET', url: '/api/v1/boards', headers: { cookie: owner.cookie } });
    const ownRow = own
      .json<{ id: string; archive_at?: string | null; member_count?: number; share_url?: string }[]>()
      .find((r) => r.id === board.id)!;
    expect(ownRow.member_count).toBe(2);
    expect(ownRow.archive_at).toBeTypeOf('string');
    expect(ownRow.share_url).toMatch(/^https?:\/\/.+\/b\/sl_[A-Za-z0-9]{22}$/);

    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });
    const connected = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { cookie: member.cookie },
    });
    const connectedRow = connected
      .json<{ id: string; archive_at?: string | null; member_count?: number; share_url?: string }[]>()
      .find((r) => r.id === board.id)!;
    expect(connectedRow.member_count).toBe(2);
    expect(connectedRow.archive_at).toBeTypeOf('string');
    expect(connectedRow.share_url).toBeUndefined();
  });

  it('GET state carries share_url/share_mode for the creator only', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });

    const ownerState = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: owner.cookie },
    });
    const ownerBody = ownerState.json<{ share_url?: string; share_mode?: string }>();
    expect(ownerBody.share_url).toMatch(/\/b\/sl_[A-Za-z0-9]{22}$/);
    expect(ownerBody.share_mode).toBe('rw');

    const memberState = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: member.cookie },
    });
    const memberBody = memberState.json<{ share_url?: string; share_mode?: string }>();
    expect(memberBody.share_url).toBeUndefined();
    expect(memberBody.share_mode).toBeUndefined();
  });

  it('computes a 20-day preset as now + 20 days (UTC instant)', async () => {
    const account = await signup(app);
    const before = Date.now();
    const board = await createBoard(app, account, { archive_after_days: 20 });
    const after = Date.now();
    const archiveAt = new Date(String(board.body.archive_at)).getTime();
    expect(archiveAt).toBeGreaterThanOrEqual(before + 20 * 86400_000 - 2000);
    expect(archiveAt).toBeLessThanOrEqual(after + 20 * 86400_000 + 2000);
    expect(board.body.archive_after_days).toBe(20);
  });

  it('computes a custom date at exactly 23:59:59 UTC', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_on: '2026-12-01' });
    expect(board.body.archive_at).toBe('2026-12-01T23:59:59.000Z');
    expect(board.body.archive_after_days).toBeNull();
  });

  it('treats null archive_after_days as Never', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_after_days: null });
    expect(board.body.archive_at).toBeNull();
    expect(board.body.archive_after_days).toBeNull();
  });

  it('reschedules and renames through PUT /meta with absolute UTC', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { archive_after_days: 10 });
    const before = Date.now();
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/meta`,
      headers: { cookie: account.cookie },
      payload: { name: 'Renamed board', archive_after_days: 30 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ name: string; archive_at: string; archive_after_days: number }>();
    expect(body.name).toBe('Renamed board');
    expect(body.archive_after_days).toBe(30);
    expect(new Date(body.archive_at).getTime()).toBeGreaterThanOrEqual(before + 30 * 86400_000 - 2000);

    const custom = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/meta`,
      headers: { cookie: account.cookie },
      payload: { archive_on: '2027-01-02' },
    });
    expect(custom.statusCode).toBe(200);
    expect(custom.json<{ archive_at: string }>().archive_at).toBe('2027-01-02T23:59:59.000Z');
  });

  it('returns not_found for a board owned by someone else', async () => {
    const owner = await signup(app);
    const stranger = await signup(app);
    const board = await createBoard(app, owner);
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/meta`,
      headers: { cookie: stranger.cookie },
      payload: { name: 'hijack' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json<{ error: string }>().error).toBe('not_found');
  });

  it('refuses the 201st member name with 409 cap_reached', async () => {
    const account = await signup(app);
    const members = Array.from({ length: 201 }, (_, i) => `member-${i}`);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards',
      headers: { cookie: account.cookie },
      payload: { name: 'Too many', members },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('cap_reached');
    expect(body.hint).toContain('200');
  });

  it('requires a credential to list boards', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/boards' });
    expect(res.statusCode).toBe(401);
  });
});
