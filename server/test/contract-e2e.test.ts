/**
 * Orchestrator-written end-to-end contract run (T12, plan).
 * Mirrors docs/03 endpoint-by-endpoint and the plan's Review Focus — it is
 * deliberately written to the FROZEN spec (docs/03 + docs/01), not to the
 * implementation, so a worker-friendly green test suite cannot drift the
 * contract. Run: npm test -w server -- contract-e2e (needs dev Postgres).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { cookiesFrom, makeApp, unique } from './helpers.js';

let app: FastifyInstance;
const created: string[] = [];

beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  // disposable spirit of the suite: purge our boards so the dev db stays clean
  for (const id of created) {
    await app.inject({ method: 'DELETE', url: `/api/v1/boards/${id}` });
  }
  await app.close();
});

const PASSWORD = 'correct horse battery';
/** share_url embeds the credential verbatim: `…/b/sl_<token>` (impl behavior). */
const slFrom = (url: string): string => url.slice(url.indexOf('/b/') + 3);

describe('contract e2e — one story against the frozen docs/03 surface', () => {
  let creator: { username: string; email: string; cookie: string };
  let board: { id: string; share_url: string };

  it('/api/v1/instance → {name} (public, no credential)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/instance' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ name: string }>().name.length).toBeGreaterThan(0);
  });

  it('auth: signup → /me → PATCH /me email lifecycle', async () => {
    const username = unique('creator');
    const email = `${username}@example.com`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username, email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(201);
    creator = { username, email, cookie: cookiesFrom(res) };

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: creator.cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ username, email });

    const newEmail = `${unique('mail')}@example.com`;
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { cookie: creator.cookie },
      payload: { email: newEmail },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json<{ email: string }>().email).toBe(newEmail);

    const bad = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { cookie: creator.cookie },
      payload: { email: 'not-an-email' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ error: string; hint: string }>()).toHaveProperty('hint');
  });

  it('boards: create (members+archive) → state shape (+share_url)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards',
      headers: { cookie: creator.cookie },
      payload: { name: 'E2E Sprint', members: ['alice', 'bob'], archive_after_days: 20 },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<Record<string, unknown>>();
    board = { id: body.id as string, share_url: body.share_url as string };
    created.push(board.id);
    expect(board.share_url).toMatch(/\/b\/sl_[A-Za-z0-9]+$/);

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: creator.cookie },
    });
    expect(state.statusCode).toBe(200);
    const s = state.json<{
      columns: { name: string }[];
      member_names: { name: string }[];
      tag_colors: unknown[];
    }>();
    expect(s.columns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done']);
    expect(s.member_names.map((m) => m.name)).toEqual(['alice', 'bob']);
    expect(s.tag_colors).toEqual([]);
    expect(state.json<Record<string, unknown>>()).not.toHaveProperty('presence');
  });

  it('share: mode toggle + regenerate (old token dies with the hinted 404)', async () => {
    const token = board.share_url.slice(board.share_url.lastIndexOf('/') + 1);

    const ro = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: creator.cookie },
      payload: { mode: 'ro' },
    });
    expect(ro.statusCode).toBe(200);

    const anonRo = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${token}` },
      payload: { title: 'x', column: 'To Do' },
    });
    expect(anonRo.statusCode).toBe(403);
    expect(anonRo.json<{ hint: string }>().hint).toMatch(/read-only/i);

    const regen = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: creator.cookie },
      payload: { mode: 'rw', regenerate: true },
    });
    expect(regen.statusCode).toBe(200);
    const oldDead = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(oldDead.statusCode).toBe(404);
    expect(oldDead.json<{ hint: string }>().hint).toMatch(/regenerated/i);

    const fresh = regen.json<{ share_url: string }>().share_url;
    expect(fresh).toMatch(/\/b\//);
    board.share_url = fresh;
    const rw = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
    });
    expect(rw.statusCode).toBe(200);
  });

  it('connections: logged-in link-open captures level; creator sees user_id', async () => {
    const member = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username: unique('member'), email: `${unique('m')}@example.com`, password: PASSWORD },
    });
    const memberCookie = cookiesFrom(member);
    const token = slFrom(board.share_url);

    const open = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/links/open`,
      headers: { cookie: memberCookie, authorization: `Bearer ${token}` },
    });
    expect(open.statusCode).toBe(200);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/connections`,
      headers: { cookie: creator.cookie },
    });
    expect(list.statusCode).toBe(200);
    const rows = list.json<{ username: string; user_id: string; level: string }[]>();
    const mine = rows.find((r) => r.username === JSON.parse(member.body).username);
    expect(mine?.user_id).toBeTruthy();
    expect(mine?.level).toBe('rw');
  });

  it('keys: account key works across /boards + /state', async () => {
    const regen = await app.inject({
      method: 'POST',
      url: '/api/v1/me/key/regenerate',
      headers: { cookie: creator.cookie },
    });
    expect(regen.statusCode).toBe(200);
    const key = regen.json<{ key: string }>().key;
    expect(key).toMatch(/^klui_/);

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/boards',
      headers: { authorization: `Bearer ${key}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json<{ id: string; role: string }[]>()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: board.id, role: 'creator' })]),
    );
  });

  it('content: create by column name, bulk, assignee strictness, move, client_ref dedup', async () => {
    const mk = (payload: Record<string, unknown>, auth = `Bearer ${slFrom(board.share_url)}`) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { authorization: auth },
        payload,
      });

    const card = await mk({
      title: 'Set up repo',
      column: 'To Do',
      assignee: 'alice',
      tags: ['infra', 'infra', 'backend'],
      due_at: '2026-11-02',
    });
    expect(card.statusCode).toBe(201);
    const created = card.json<{ id: string; tags: string[]; due_at: string }>();
    expect(created.tags).toEqual(['infra', 'backend']);
    expect(created.due_at).toBe('2026-11-02T00:00:00.000Z');
    const cardId = created.id;

    const legacy = await mk({ title: 'legacy', column: 'To Do', position: 0 });
    expect(legacy.statusCode).toBe(400);
    expect(legacy.json<{ hint: string }>().hint).toContain('position field removed');

    const badAssignee = await mk({ title: 'x', column: 'To Do', assignee: 'charlie' });
    expect(badAssignee.statusCode).toBe(422);
    expect(badAssignee.json<{ hint: string }>().hint).toContain('alice');

    const bulk = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards/bulk`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
      payload: { column: 'To Do', lines: ['Ship API', 'Write docs', 'Deploy'] },
    });
    expect(bulk.statusCode).toBe(201);
    expect(bulk.json<{ cards: unknown[] }>().cards.length).toBe(3);

    const move = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${cardId}/move`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
      payload: { column: 'Done' },
    });
    expect(move.statusCode).toBe(200);
    const moved = move.json<{ id: string; column_id: string }>();
    expect(moved.column_id).toBeTruthy();
    expect(move.json<{ tags: string[]; due_at: string }>()).toMatchObject({
      tags: ['infra', 'backend'],
      due_at: '2026-11-02T00:00:00.000Z',
    });
    // card now lives in the Done column (state-level check, docs/01 §4.3 move semantics)
    const after = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
    });
    const s2 = after.json<{
      columns: { id: string; name: string }[];
      cards: { id: string; column_id: string }[];
    }>();
    const doneId = s2.columns.find((c) => c.name === 'Done')?.id;
    expect(s2.cards.find((c) => c.id === cardId)?.column_id).toBe(doneId);

    const dup = await mk({ title: 'dedup me', column: 'To Do', client_ref: 'e2e-1' });
    const again = await mk({ title: 'dedup me', column: 'To Do', client_ref: 'e2e-1' });
    expect(dup.statusCode).toBe(201);
    expect(again.statusCode).toBe(200);
    expect(again.json<{ id: string }>().id).toBe(dup.json<{ id: string }>().id);
  });

  it('lifecycle REST: archive → read-only w/ hint → restore', async () => {
    const arc = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/archive`,
      headers: { cookie: creator.cookie },
    });
    expect(arc.statusCode).toBe(200);

    const write = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
      payload: { title: 'nope', column: 'To Do' },
    });
    expect(write.statusCode).toBe(403);
    // archived boards read as read-only: accept either phrasing of the hint
    expect(write.json<{ hint: string }>().hint).toMatch(/read-only|archived/i);

    const restore = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/restore`,
      headers: { cookie: creator.cookie },
      payload: { archive_after_days: 10 },
    });
    expect(restore.statusCode).toBe(200);
    const okAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
      payload: { title: 'back', column: 'To Do' },
    });
    expect(okAgain.statusCode).toBe(201);
  });

  it('exports: md + json shapes (docs/01 §4.6)', async () => {
    const md = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
    });
    expect(md.statusCode).toBe(200);
    const text = md.body;
    expect(text).toContain('# E2E Sprint');
    expect(text).toContain('## To Do');
    expect(text).toMatch(/^-\s.*@/m);
    expect(text).toContain('- [ ] **infra, backend** Set up repo — @[alice] — due 2026-11-02');

    const json = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.json`,
      headers: { authorization: `Bearer ${slFrom(board.share_url)}` },
    });
    expect(json.statusCode).toBe(200);
    const parsed = JSON.parse(json.body) as { columns: unknown[] };
    expect(parsed.columns.length).toBeGreaterThanOrEqual(3);
    expect(
      JSON.parse(json.body).cards.find((c: { title: string }) => c.title === 'Set up repo'),
    ).toMatchObject({
      tags: ['infra', 'backend'],
      due_at: '2026-11-02T00:00:00.000Z',
    });
  });

  it('admin: /admin/users is admin-only (round-1)', async () => {
    const admin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username: unique('admin'), email: `${unique('a')}@example.com`, password: PASSWORD },
    });
    const adminCookie = cookiesFrom(admin);
    const adminId = admin.json<{ id: string }>().id;
    await app.prisma.user.update({ where: { id: adminId }, data: { is_instance_admin: true } });

    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { cookie: adminCookie },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<Record<string, unknown>[]>()).toContainEqual(
      expect.objectContaining({ username: creator.username, is_instance_admin: expect.any(Boolean) }),
    );

    const anon = await app.inject({ method: 'GET', url: '/api/v1/admin/users' });
    expect(anon.statusCode).toBe(401);
    const normal = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username: unique('plain'), email: `${unique('p')}@example.com`, password: PASSWORD },
    });
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/users',
      headers: { cookie: cookiesFrom(normal) },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('scope discipline: a foreign credential never sees this board (Review Focus #1)', async () => {
    const stranger = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username: unique('stranger'), email: `${unique('s')}@example.com`, password: PASSWORD },
    });
    const secretBoard = await app.inject({
      method: 'POST',
      url: '/api/v1/boards',
      headers: { cookie: cookiesFrom(stranger) },
      payload: { name: 'private', members: ['x'], archive_after_days: 10 },
    });
    created.push((JSON.parse(secretBoard.body) as { id: string }).id);

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: cookiesFrom(stranger) },
    });
    expect(res.statusCode).toBe(404);
  });
});
