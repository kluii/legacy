import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { issueAccountKey } from '../src/services/keys.js';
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
  title = 'Commented',
): Promise<{ id: string }> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/boards/${boardId}/cards`,
    headers: { cookie },
    payload: { title, column: 'To Do' },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ id: string }>();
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
  expect(res.statusCode).toBe(200);
  return String(res.json<{ share_url: string }>().share_url).split('/b/')[1];
}

async function postComment(
  app: FastifyInstance,
  cardId: string,
  headers: Record<string, string>,
  payload: Record<string, unknown> = { body: 'hello' },
) {
  return app.inject({
    method: 'POST',
    url: `/api/v1/cards/${cardId}/comments`,
    headers,
    payload,
  });
}

describe('card comments', () => {
  it('creates from a session and lists by created_at then id', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie);

    const created = await postComment(app, card.id, { cookie: account.cookie }, { body: 'first note' });
    expect(created.statusCode).toBe(201);
    const comment = created.json<{
      id: string;
      body: string;
      author_type: string;
      author_label: string;
      created_at: string;
    }>();
    expect(comment.body).toBe('first note');
    expect(comment.author_type).toBe('human');
    expect(comment.author_label).toBe(account.username);
    expect(comment.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const older = new Date('2026-01-01T00:00:00.000Z');
    const newer = new Date('2026-01-02T00:00:00.000Z');
    const [tieA, tieB] = [randomUUID(), randomUUID()].sort();
    await app.prisma.comment.create({
      data: {
        id: tieB,
        card_id: card.id,
        body: 'tie b',
        author_type: 'human',
        author_label: 'x',
        created_at: older,
      },
    });
    await app.prisma.comment.create({
      data: {
        id: tieA,
        card_id: card.id,
        body: 'tie a',
        author_type: 'human',
        author_label: 'x',
        created_at: older,
      },
    });
    await app.prisma.comment.create({
      data: { card_id: card.id, body: 'newer', author_type: 'human', author_label: 'x', created_at: newer },
    });

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/cards/${card.id}/comments`,
      headers: { cookie: account.cookie },
    });
    expect(list.statusCode).toBe(200);
    const bodies = list.json<{ body: string }[]>().map((c) => c.body);
    expect(bodies).toEqual(['tie a', 'tie b', 'newer', 'first note']);
  });

  it('derives author_type server-side: key = agent, session/share = human; body cannot override', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });
    const card = await createCard(app, board.id, owner.cookie);

    const session = await postComment(
      app,
      card.id,
      { cookie: owner.cookie },
      { body: 'session', author_type: 'agent', author_label: 'custom label' },
    );
    expect(session.statusCode).toBe(201);
    expect(session.json<{ author_type: string; author_label: string }>()).toMatchObject({
      author_type: 'human',
      author_label: 'custom label',
    });

    const { plaintext } = await issueAccountKey(app.prisma, owner.id);
    const keyComment = await postComment(
      app,
      card.id,
      { authorization: `Bearer ${plaintext}` },
      { body: 'key' },
    );
    expect(keyComment.statusCode).toBe(201);
    expect(keyComment.json<{ author_type: string; author_label: string }>()).toMatchObject({
      author_type: 'agent',
      author_label: owner.username,
    });

    const token = await shareToken(app, board.id, owner.cookie, 'rw');
    const anonymous = await postComment(app, card.id, { authorization: `Bearer ${token}` }, { body: 'anon' });
    expect(anonymous.statusCode).toBe(201);
    expect(anonymous.json<{ author_type: string; author_label: string }>()).toMatchObject({
      author_type: 'human',
      author_label: 'anonymous',
    });

    const named = await postComment(
      app,
      card.id,
      { authorization: `Bearer ${token}`, cookie: member.cookie },
      { body: 'named share' },
    );
    expect(named.statusCode).toBe(201);
    expect(named.json<{ author_type: string; author_label: string }>()).toMatchObject({
      author_type: 'human',
      author_label: member.username,
    });
  });

  it('caps a card at 100 comments with a 409 conflict hint', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie);
    await app.prisma.comment.createMany({
      data: Array.from({ length: 100 }, () => ({
        card_id: card.id,
        body: 'old',
        author_type: 'human',
        author_label: 'x',
      })),
    });

    const res = await postComment(app, card.id, { cookie: account.cookie }, { body: 'overflow' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: 'conflict',
      hint: 'a card holds at most 100 comments; delete old ones to make room',
    });
  });

  it('returns 404 for a foreign card and for a missing card', async () => {
    const owner = await signup(app);
    const stranger = await signup(app);
    const board = await createBoard(app, owner);
    const card = await createCard(app, board.id, owner.cookie);

    const foreign = await postComment(app, card.id, { cookie: stranger.cookie }, { body: 'nope' });
    expect(foreign.statusCode).toBe(404);
    const foreignList = await app.inject({
      method: 'GET',
      url: `/api/v1/cards/${card.id}/comments`,
      headers: { cookie: stranger.cookie },
    });
    expect(foreignList.statusCode).toBe(404);

    const missing = await postComment(
      app,
      '00000000-0000-4000-8000-000000000099',
      { cookie: owner.cookie },
      { body: 'nope' },
    );
    expect(missing.statusCode).toBe(404);
  });

  it('allows the author or board creator to delete, and nobody else', async () => {
    const owner = await signup(app);
    const member = await signup(app);
    const board = await createBoard(app, owner);
    await app.prisma.connection.create({ data: { user_id: member.id, board_id: board.id, level: 'rw' } });
    const card = await createCard(app, board.id, owner.cookie);

    const ownerComment = await postComment(app, card.id, { cookie: owner.cookie }, { body: 'owner note' });
    const ownerId = ownerComment.json<{ id: string }>().id;
    const denied = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${ownerId}`,
      headers: { cookie: member.cookie },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json<{ hint: string }>().hint.toLowerCase()).toContain('comment author');

    const memberComment = await postComment(app, card.id, { cookie: member.cookie }, { body: 'member note' });
    const memberId = memberComment.json<{ id: string }>().id;
    const own = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${memberId}`,
      headers: { cookie: member.cookie },
    });
    expect(own.statusCode).toBe(200);
    expect(own.json()).toEqual({ deleted: true, id: memberId });

    const moderated = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${ownerId}`,
      headers: { cookie: owner.cookie },
    });
    expect(moderated.statusCode).toBe(200);
    expect(await app.prisma.comment.count({ where: { card_id: card.id } })).toBe(0);
  });

  it('emits comment.created and comment.deleted on the board stream', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie);
    const seen: { type: string; payload: Record<string, unknown> }[] = [];
    const stop = bus.listen(board.id, (event) =>
      seen.push({ type: event.type, payload: event.payload as Record<string, unknown> }),
    );

    const created = await postComment(app, card.id, { cookie: account.cookie }, { body: 'evented' });
    const commentId = created.json<{ id: string }>().id;
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${commentId}`,
      headers: { cookie: account.cookie },
    });
    stop();

    const createEvent = seen.find((event) => event.type === 'comment.created');
    expect(createEvent?.payload).toMatchObject({
      card_id: card.id,
      comment: { id: commentId, body: 'evented' },
    });
    const deleteEvent = seen.find((event) => event.type === 'comment.deleted');
    expect(deleteEvent?.payload).toEqual({ card_id: card.id, comment_id: commentId });
  });

  it('keeps archived-board rules: comments list stays readable, writes are refused', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie);
    const created = await postComment(app, card.id, { cookie: account.cookie }, { body: 'before archive' });
    const commentId = created.json<{ id: string }>().id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/archive`,
      headers: { cookie: account.cookie },
    });

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/cards/${card.id}/comments`,
      headers: { cookie: account.cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json<{ body: string }[]>()[0].body).toBe('before archive');

    const write = await postComment(app, card.id, { cookie: account.cookie }, { body: 'after archive' });
    expect(write.statusCode).toBe(403);
    expect(write.json<{ hint: string }>().hint.toLowerCase()).toContain('archived');

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${commentId}`,
      headers: { cookie: account.cookie },
    });
    expect(remove.statusCode).toBe(403);
  });
});

describe('comment exports', () => {
  it('adds top-level comments to export.json without changing /state', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie, 'Exported');
    await postComment(app, card.id, { cookie: account.cookie }, { body: 'exported note' });

    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/state`,
      headers: { cookie: account.cookie },
    });
    expect(state.json<Record<string, unknown>>()).not.toHaveProperty('comments');

    const json = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.json`,
      headers: { cookie: account.cookie },
    });
    expect(json.statusCode).toBe(200);
    const parsed = json.json<{ id: string; comments: Record<string, unknown>[] }>();
    expect(parsed.id).toBe(board.id);
    expect(parsed.comments).toHaveLength(1);
    expect(parsed.comments[0]).toMatchObject({
      card_id: card.id,
      body: 'exported note',
      author_type: 'human',
      author_label: account.username,
    });
  });

  it('renders each comment under its card in markdown', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account);
    const card = await createCard(app, board.id, account.cookie, 'Markdown card');
    const created = await postComment(app, card.id, { cookie: account.cookie }, { body: 'look here' });
    const createdAt = created.json<{ created_at: string }>().created_at.slice(0, 10);

    const md = await app.inject({
      method: 'GET',
      url: `/api/v1/boards/${board.id}/export.md`,
      headers: { cookie: account.cookie },
    });
    expect(md.statusCode).toBe(200);
    expect(md.body).toContain('- [ ] Markdown card');
    expect(md.body).toContain(`> [${account.username}/human, ${createdAt}] look here`);
  });
});
