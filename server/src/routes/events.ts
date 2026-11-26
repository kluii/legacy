import type { FastifyInstance, FastifyRequest } from 'fastify';
import { resolveCredential, type Credential } from '../plugins/auth.js';
import { bus, type SseEvent } from '../realtime/bus.js';
import { resolveBoardAccess } from '../services/access.js';
import { boardAccess } from './columns.js';
import { schemaFor } from './schema.js';

function keepaliveMs(): number {
  return Number.parseInt(process.env.KLUI_SSE_KEEPALIVE_MS ?? '25000', 10);
}

function validateMs(): number {
  return Number.parseInt(process.env.KLUI_SSE_VALIDATE_MS ?? '5000', 10);
}

function frame(event: SseEvent): string {
  const id = event.id !== undefined ? `id: ${event.id}\n` : '';
  return `${id}event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
}

/**
 * Live raw sockets of every open board stream, tracked PER APP INSTANCE.
 * app.close() waits for in-flight requests, and a hijacked SSE reply never
 * finishes on its own — without this drain, SIGTERM would hang until Docker's
 * stop timeout SIGKILLs the process. The onClose hook ends every tracked
 * stream, so clients see a clean end-of-stream (they reconnect and replay from
 * Last-Event-ID).
 */
declare module 'fastify' {
  interface FastifyInstance {
    sseOpenStreams: Set<import('node:http').ServerResponse>;
  }
}

function registerDrain(app: FastifyInstance): void {
  if (app.hasDecorator('sseOpenStreams')) return;
  app.decorate('sseOpenStreams', new Set<import('node:http').ServerResponse>());
  // preClose, not onClose: Fastify runs preClose BEFORE the http server starts
  // waiting on open sockets — onClose would fire only after the wait we must prevent.
  // (The hook receives options, not the instance — close over `app` instead.)
  app.addHook('preClose', async () => {
    for (const res of [...app.sseOpenStreams]) res.end();
  });
}

export function registerEventRoutes(app: FastifyInstance): void {
  registerDrain(app);
  app.get(
    '/api/v1/boards/:id/events',
    { schema: schemaFor('GET', '/api/v1/boards/:id/events') },
    async (req: FastifyRequest, reply) => {
      const { id } = req.params as { id: string };
      const access = await boardAccess(app, req, id, 'ro');
      const credential = req.credential as Credential;
      const authHeader = req.headers.authorization;
      const sessionCookie = req.cookies?.klui_session;
      const lastEventId = Number.parseInt(String(req.headers['last-event-id'] ?? '0'), 10);

      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Klui-Level': access.level,
      });
      res.write(': connected\n\n');

      let closed = false;
      const send = (event: SseEvent) => {
        if (closed) return;
        res.write(frame(event));
      };
      app.sseOpenStreams.add(res);

      if (Number.isFinite(lastEventId) && lastEventId > 0) {
        // Round-3: a cursor older than the retained window cannot be bridged by
        // replay (pruned events would reopen a silent gap) — ask for a full
        // refetch instead of streaming a partial history.
        const oldest = await bus.oldestEventId(id);
        if (oldest !== null && lastEventId < oldest - 1) {
          send({ type: 'snapshot.required', payload: { reason: 'cursor_older_than_retention' } });
        } else {
          for (const event of await bus.replay(id, lastEventId)) send(event);
        }
      }

      const subscriberId = bus.subscribe(id, credential, send);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        clearInterval(validator);
        bus.unsubscribe(id, subscriberId);
        app.sseOpenStreams.delete(res);
      };

      const keepalive = setInterval(() => {
        if (!closed) res.write(': ping\n\n');
      }, keepaliveMs());
      keepalive.unref?.();

      const validator = setInterval(() => {
        void (async () => {
          if (closed) return;
          try {
            const fresh = await resolveCredential(authHeader, sessionCookie, app.log, app.prisma);
            await resolveBoardAccess(app.prisma, fresh, id);
          } catch {
            send({
              type: 'forbidden',
              payload: {
                error: 'forbidden',
                hint: 'this credential no longer has access to the board (connection revoked or key invalidated)',
              },
            });
            cleanup();
            res.end();
          }
        })();
      }, validateMs());
      validator.unref?.();

      req.raw.on('close', cleanup);
      res.on('close', cleanup);
      res.on('error', cleanup);
    },
  );
}
