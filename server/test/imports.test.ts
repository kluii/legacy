import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup, unique } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';
import { defaultTagColor } from '../src/services/tags.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

type Json = Record<string, unknown>;

async function createCard(boardId: string, cookie: string, payload: Record<string, unknown>): Promise<Json> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json<Json>();
}

async function exportBoard(boardId: string, headers: Record<string, string>): Promise<Json> {
  const res = await app.inject({ method: 'GET', url: `/api/v1/boards/${boardId}/export.json`, headers });
  expect(res.statusCode).toBe(200);
  return res.json<Json>();
}

async function stateBoard(boardId: string, headers: Record<string, string>): Promise<Json> {
  const res = await app.inject({ method: 'GET', url: `/api/v1/boards/${boardId}/state`, headers });
  expect(res.statusCode).toBe(200);
  return res.json<Json>();
}

describe('Klui round-trip restore', () => {
  it('restores every supported field as a new board owned by the caller', async () => {
    const owner = await signup(app);
    const importer = await signup(app);
    const board = await createBoard(app, owner, {
      name: `Round trip ${unique('b')}`,
      members: ['alice', 'bob'],
    });

    await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/tags`,
      headers: { cookie: owner.cookie },
      payload: { infra: '#6798ff' },
    });

    const ship = await createCard(board.id, owner.cookie, {
      title: 'Ship it',
      description: 'line one\nline two',
      assignee: 'alice',
      tags: ['infra', 'backend'],
      due_at: '2026-11-02',
      column: 'To Do',
    });
    await createCard(board.id, owner.cookie, { title: 'Plain', column: 'Done' });

    const firstComment = await app.inject({
      method: 'POST',
      url: `/api/v1/cards/${String(ship.id)}/comments`,
      headers: { cookie: owner.cookie },
      payload: { body: 'handoff note' },
    });
    expect(firstComment.statusCode).toBe(201);
    await app.prisma.comment.create({
      data: {
        card_id: String(ship.id),
        body: 'historical note',
        author_type: 'agent',
        author_label: 'old-agent',
        created_at: new Date('2025-01-02T03:04:05.000Z'),
      },
    });

    const exported = await exportBoard(board.id, { cookie: owner.cookie });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/klui',
      headers: { cookie: importer.cookie },
      payload: { data: exported, board_name: 'Restored copy' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{
      board: Json;
      imported: Json;
      losses: unknown[];
    }>();
    expect(body.losses).toEqual([]);
    expect(body.imported).toEqual({ columns: 3, cards: 2, members: 2, comments: 2 });
    expect(body.board).toMatchObject({
      name: 'Restored copy',
      role: 'creator',
      archived: false,
      archive_after_days: null,
      archive_at: null,
    });
    expect(body.board.id).not.toBe(board.id);
    expect(String(body.board.share_url)).toContain('/b/');

    const restored = await exportBoard(String(body.board.id), { cookie: importer.cookie });

    const columns = (exported.columns as Json[]).map((c) => ({ name: c.name, position: c.position }));
    const restoredColumns = (restored.columns as Json[]).map((c) => ({ name: c.name, position: c.position }));
    expect(restoredColumns).toEqual(columns);
    expect(restored.member_names).toEqual(exported.member_names);
    expect(restored.tag_colors).toEqual(exported.tag_colors);

    const exportedCards = exported.cards as Json[];
    const restoredCards = restored.cards as Json[];
    expect(restoredCards).toHaveLength(2);
    for (const original of exportedCards) {
      const copy = restoredCards.find((c) => c.title === original.title);
      expect(copy).toBeTruthy();
      expect(copy).toMatchObject({
        title: original.title,
        description: original.description,
        assignee: original.assignee,
        tags: original.tags,
        due_at: original.due_at,
        position: original.position,
        created_at: original.created_at,
        updated_at: original.updated_at,
      });
      expect(copy!.id).not.toBe(original.id);
      expect(copy!.column_id).not.toBe(original.column_id);
    }

    const comments = restored.comments as Json[];
    expect(comments).toHaveLength(2);
    const historical = comments.find((c) => c.body === 'historical note');
    expect(historical).toMatchObject({
      author_type: 'agent',
      author_label: 'old-agent',
      created_at: '2025-01-02T03:04:05.000Z',
    });
    expect(historical!.card_id).toBe(restoredCards.find((c) => c.title === 'Ship it')!.id);
    expect(comments.find((c) => c.body === 'handoff note')).toMatchObject({
      author_type: 'human',
      author_label: owner.username,
    });
  });

  it('accepts an account key and never restores the operator archive default', async () => {
    const owner = await signup(app);
    const importer = await signup(app);
    const board = await createBoard(app, owner, { archive_after_days: 10 });
    const exported = await exportBoard(board.id, { cookie: owner.cookie });
    const { plaintext } = await issueAccountKey(app.prisma, importer.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/klui',
      headers: { authorization: `Bearer ${plaintext}` },
      payload: { data: exported },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ board: Json }>();
    expect(body.board.archive_after_days).toBeNull();
    expect(body.board.archive_at).toBeNull();

    const scheduled = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/klui',
      headers: { cookie: importer.cookie },
      payload: { data: exported, board_name: 'Scheduled restore', archive_after_days: 30 },
    });
    expect(scheduled.statusCode).toBe(201);
    const scheduledBoard = scheduled.json<{ board: Json }>().board;
    expect(scheduledBoard.archive_after_days).toBe(30);
    const archiveAt = new Date(String(scheduledBoard.archive_at)).getTime();
    expect(archiveAt).toBeGreaterThan(Date.now() + 29 * 86400_000);
    expect(archiveAt).toBeLessThan(Date.now() + 31 * 86400_000);
  });

  it('refuses share tokens and board keys with the sign-in hint', async () => {
    const owner = await signup(app);
    const board = await createBoard(app, owner);
    const exported = await exportBoard(board.id, { cookie: owner.cookie });

    const share = await app.inject({
      method: 'PUT',
      url: `/api/v1/boards/${board.id}/share`,
      headers: { cookie: owner.cookie },
      payload: { mode: 'rw' },
    });
    const shareToken = String(share.json<{ share_url: string }>().share_url).split('/b/')[1];

    const key = await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/keys`,
      headers: { cookie: owner.cookie },
      payload: { level: 'rw' },
    });
    const boardKey = String(key.json<{ key: string }>().key);

    for (const token of [shareToken, boardKey]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/boards/import/klui',
        headers: { authorization: `Bearer ${token}` },
        payload: { data: exported },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json<{ hint: string }>().hint).toBe('imports create boards owned by the caller; sign in');
    }
  });
});

function trelloFixture(): Json {
  return {
    id: 'trello-board',
    name: 'Trello source',
    desc: 'Board description',
    lists: [
      { id: 'l1', name: 'Backlog', closed: false, pos: 1 },
      { id: 'l2', name: 'Archived', closed: true, pos: 2 },
      { id: 'l3', name: 'Doing', closed: false, pos: 3 },
    ],
    labels: [
      { id: 'lab1', name: 'Bug', color: 'red' },
      { id: 'lab2', name: '', color: 'green' },
      { id: 'lab3', name: 'Custom', color: 'chartreuse' },
    ],
    members: [
      { id: 'm1', fullName: 'Alice A', username: 'alice' },
      { id: 'm2', fullName: 'Bob B', username: 'bob' },
    ],
    cards: [
      {
        id: 'c1',
        name: 'Fix login',
        desc: 'Broken',
        due: '2026-10-10T12:34:00.000Z',
        closed: false,
        idList: 'l1',
        pos: 65535,
        idLabels: ['lab1', 'lab2', 'lab3'],
        idMembers: ['m1'],
        shortLink: 'abc123',
      },
      { id: 'c2', name: 'Closed card', closed: true, idList: 'l1', pos: 131071 },
      { id: 'c3', name: 'Do work', idList: 'l3', pos: 16384, idMembers: ['m2'] },
      { id: 'c4', name: 'In closed list', idList: 'l2', pos: 1 },
    ],
    actions: [
      {
        id: 'a1',
        type: 'commentCard',
        date: '2026-10-11T09:00:00.000Z',
        data: { text: 'first note', card: { id: 'c1' } },
        memberCreator: { id: 'm1', fullName: 'Alice A', username: 'alice' },
      },
      { id: 'a2', type: 'createCard', date: '2026-10-11T10:00:00.000Z', data: {} },
      {
        id: 'a3',
        type: 'commentCard',
        date: '2026-10-12T09:00:00.000Z',
        data: { text: 'second note', card: { id: 'c3' } },
      },
    ],
  };
}

describe('Trello JSON import', () => {
  it('previews counts + losses without creating anything, then confirms the mapping', async () => {
    const account = await signup(app);
    const before = await app.prisma.board.count({ where: { owner_id: account.id } });

    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/trello/preview',
      headers: { cookie: account.cookie },
      payload: { data: trelloFixture(), board_name: 'Imported from Trello' },
    });
    expect(preview.statusCode).toBe(200);
    const previewBody = preview.json<{
      report: Json;
      counts: Json;
      board_name: string;
      labels: number;
      columns: number;
      cards: number;
    }>();
    expect(previewBody.counts).toEqual({ columns: 2, cards: 2, members: 2, comments: 2 });
    expect(previewBody).toMatchObject({
      board_name: 'Imported from Trello',
      columns: 2,
      cards: 2,
      labels: 3,
      members: 2,
      comments: 2,
    });
    expect(await app.prisma.board.count({ where: { owner_id: account.id } })).toBe(before);
    expect(previewBody.report.note).toBe(
      'Trello board JSON contains only the last 1,000 actions; older comments may be missing — that is a Trello export limit',
    );
    expect(previewBody.report.truncated_actions).toBe(false);
    const previewLosses = (previewBody.report.losses as Json[]).map(
      (loss) => `${loss.item} | ${loss.reason}`,
    );
    expect(previewLosses).toContain(
      'closed list "Archived" (1 cards) | archived lists are not imported — re-open the list in Trello first',
    );
    expect(previewLosses.some((loss) => loss.startsWith('closed card "Closed card"'))).toBe(true);
    expect(previewLosses.some((loss) => loss.includes('board description'))).toBe(true);

    const confirm = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/trello',
      headers: { cookie: account.cookie },
      payload: { data: trelloFixture(), board_name: 'Imported from Trello' },
    });
    expect(confirm.statusCode).toBe(201);
    const confirmed = confirm.json<{ board: Json; imported: Json; losses: Json[]; report: Json }>();
    expect(confirmed.imported).toEqual({ columns: 2, cards: 2, members: 2, comments: 2 });
    expect(confirmed.board.name).toBe('Imported from Trello');
    expect(confirmed.board.archive_after_days).toBeNull();
    expect((confirmed.report.losses as Json[]).length).toBe(confirmed.losses.length);

    const state = await stateBoard(String(confirmed.board.id), { cookie: account.cookie });
    expect((state.columns as Json[]).map((c) => [c.name, c.position])).toEqual([
      ['Backlog', 1024],
      ['Doing', 2048],
    ]);
    expect((state.member_names as Json[]).map((m) => m.name)).toEqual(['Alice A', 'Bob B']);
    expect(state.tag_colors).toEqual(
      expect.arrayContaining([
        { name: 'Bug', color: '#eb5757' },
        { name: 'green', color: '#27ae60' },
        { name: 'Custom', color: defaultTagColor('Custom') },
      ]),
    );

    const cards = state.cards as Json[];
    const fix = cards.find((c) => c.title === 'Fix login')!;
    expect(fix).toMatchObject({
      description: 'Broken',
      assignee: 'Alice A',
      tags: ['Bug', 'green', 'Custom'],
      due_at: '2026-10-10T00:00:00.000Z',
      position: 1024,
    });
    expect(cards.find((c) => c.title === 'Do work')).toMatchObject({ assignee: 'Bob B', position: 1024 });
    expect(cards.some((c) => c.title === 'Closed card' || c.title === 'In closed list')).toBe(false);

    const exported = await exportBoard(String(confirmed.board.id), { cookie: account.cookie });
    const comments = exported.comments as Json[];
    expect(comments).toHaveLength(2);
    expect(comments.find((c) => c.body === 'first note')).toMatchObject({
      card_id: fix.id,
      author_type: 'human',
      author_label: 'Alice A',
      created_at: '2026-10-11T09:00:00.000Z',
    });
    expect(comments.find((c) => c.body === 'second note')).toMatchObject({
      author_label: 'anonymous',
      created_at: '2026-10-12T09:00:00.000Z',
    });
    expect((confirmed.report.notes as string[]).some((note) => note.includes('shortLinks'))).toBe(true);
  });

  it('turns list/member cap overflows into losses', async () => {
    const account = await signup(app);
    const lists = Array.from({ length: 31 }, (_, index) => ({
      id: `l${index}`,
      name: `List ${index + 1}`,
      closed: false,
      pos: index,
    }));
    const members = Array.from({ length: 201 }, (_, index) => ({
      id: `m${index}`,
      fullName: `Member ${index + 1}`,
      username: `member${index + 1}`,
    }));
    const data = {
      name: 'Cap test',
      lists,
      cards: [{ id: 'c1', name: 'Over cap member', idList: 'l0', pos: 1, idMembers: ['m200'] }],
      labels: [],
      members,
      actions: [],
    };

    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/trello/preview',
      headers: { cookie: account.cookie },
      payload: { data },
    });
    expect(preview.statusCode).toBe(200);
    const body = preview.json<{ counts: Json; report: Json }>();
    expect(body.counts).toMatchObject({ columns: 30, cards: 1, members: 200, comments: 0 });
    const text = (body.report.losses as Json[]).map((loss) => `${loss.item} | ${loss.reason}`).join('\n');
    expect(text).toContain('list "List 31" (0 cards)');
    expect(text).toContain('at most 30 columns');
    expect(text).toContain('member "Member 201"');
    expect(text).toContain('at most 200 member names');
    expect(text).toContain('assignees not on the board');
  });

  it("notes Trello's 1,000-action export limit when truncation was observed", async () => {
    const account = await signup(app);
    const actions = Array.from({ length: 1000 }, (_, index) => ({
      id: `a${index}`,
      type: 'createCard',
      date: '2026-01-01T00:00:00.000Z',
      data: {},
    }));
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/trello/preview',
      headers: { cookie: account.cookie },
      payload: { data: { name: 'Actions', lists: [], cards: [], labels: [], members: [], actions } },
    });
    expect(preview.statusCode).toBe(200);
    const report = preview.json<{ report: Json }>().report;
    expect(report.truncated_actions).toBe(true);
    const notes = report.notes as string[];
    expect(notes).toHaveLength(3);
    expect(notes[2]).toContain('exactly 1,000 actions');
  });

  it('returns 400 with the Trello guidance for a body that is neither format', async () => {
    const account = await signup(app);
    for (const data of [{ hello: 'world' }, 'just a string', 42]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/boards/import/trello/preview',
        headers: { cookie: account.cookie },
        payload: { data },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json<{ hint: string }>().hint).toBe(
        'file looks like neither a Trello board export nor a Klui export — export the board from Trello (Menu → Share → Print,Export JSON)',
      );
    }
  });

  it('enforces the 5 MB route body limit', async () => {
    const account = await signup(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/boards/import/trello/preview',
      headers: { cookie: account.cookie },
      payload: { data: { lists: [], cards: [], padding: 'x'.repeat(5_100_000) } },
    });
    expect([400, 413]).toContain(res.statusCode);
  });

  it('documents all three import routes in the OpenAPI artifact', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(res.statusCode).toBe(200);
    const paths = res.json<{ paths: Record<string, unknown> }>().paths;
    expect(Object.keys(paths)).toContain('/api/v1/boards/import/klui');
    expect(Object.keys(paths)).toContain('/api/v1/boards/import/trello/preview');
    expect(Object.keys(paths)).toContain('/api/v1/boards/import/trello');
  });
});
