/**
 * Shutdown-path proof (Phase 4): an open SSE stream must not block app.close().
 * Fastify's close waits for in-flight requests to end; a hijacked SSE reply never
 * ends on its own, so without draining streams explicitly the whole process would
 * hang on SIGTERM until Docker's stop timeout SIGKILLs it (rolling the deploy to a
 * torn state mid-transaction).
 */
import { afterAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';

const apps: FastifyInstance[] = [];
afterAll(async () => {
  for (const app of apps) await app.close().catch(() => undefined);
});

describe('shutdown drains open SSE streams', () => {
  it('app.close() resolves within 5s with a live board stream attached', async () => {
    const app = await makeApp();
    apps.push(app);
    const account = await signup(app);
    const { id: boardId } = await createBoard(app, account);
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('no listening address');

    const controller = new AbortController();
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/boards/${boardId}/events`, {
      headers: { cookie: account.cookie, accept: 'text/event-stream' },
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const first = await reader.read(); // ': connected'
    expect(first.done).toBe(false);

    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(5000);

    // The client observes a clean end-of-stream, not a torn socket.
    const tail = await reader.read();
    expect(tail.done).toBe(true);
    controller.abort();
  });
});
