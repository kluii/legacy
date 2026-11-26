/**
 * Fastify app assembly. Boots on PORT (default 8123 — NEVER 8000; Honcho owns it
 * on Will's VM), serves the OpenAPI docs, the 501 contract stubs, /healthz and
 * (when built) the web SPA statically.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { PrismaClient } from '@prisma/client';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod/v4';
import { errorHandler } from './lib/errors.js';
import { prisma as defaultPrisma } from './lib/prisma.js';
import { authPlugin } from './plugins/auth.js';
import { bootstrapPlugin } from './plugins/bootstrap.js';
import { rateLimitPlugin } from './plugins/rate-limit.js';
import { registerAccountKeyRoutes } from './routes/account-key.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerBoardKeyRoutes } from './routes/board-keys.js';
import { registerBoardRoutes } from './routes/boards.js';
import { registerCardRoutes } from './routes/cards.js';
import { registerColumnRoutes } from './routes/columns.js';
import { registerCommentRoutes } from './routes/comments.js';
import { registerConnectionRoutes } from './routes/connections.js';
import { registerDigestRoutes } from './routes/digest.js';
import { registerEventRoutes } from './routes/events.js';
import { registerExportRoutes } from './routes/exports.js';
import { registerImportRoutes } from './routes/imports.js';
import { registerInstanceRoutes } from './routes/instance.js';
import { registerShareRoutes } from './routes/share.js';
import { registerTagRoutes } from './routes/tags.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { registerContractRoutes } from './routes/contract-stubs.js';
import { registerMeRoutes } from './routes/me.js';
import { registerMcpRoutes } from './routes/mcp.js';
import { registerOgRoutes } from './routes/og.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // server/src (dev) or server/dist (built)
const WEB_DIST_DIR = path.resolve(HERE, '../../web/dist');

export interface BuildAppOptions {
  /** Prisma client override (tests). Default: a real client on DATABASE_URL. */
  prisma?: PrismaClient;
  /** Hourly sweeper tick on/off (off in tests). Default: on. */
  enableSweeper?: boolean;
  /** Static SPA dir override; null disables static serving entirely. */
  webDistDir?: string | null;
}

function serverVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(HERE, '../package.json'), 'utf8')) as {
      version?: string;
    };
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const healthzResponseSchema = z
  .object({
    version: z.string(),
    db: z.enum(['up', 'down']),
  })
  .describe('liveness probe (docs/05 §5)');

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const prisma = opts.prisma ?? defaultPrisma;
  const version = serverVersion();

  const app = Fastify({
    logger: { level: process.env.KLUI_LOG_LEVEL ?? 'info' },
    trustProxy: true, // X-Forwarded-Proto respected per docs/05 §7
    // On close: destroy sockets that are done (incl. SSE streams drained by the
    // onClose hook in routes/events.ts) so the process exits promptly on SIGTERM.
    forceCloseConnections: 'idle',
  });

  app.decorate('prisma', prisma);
  app.withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // --- OpenAPI (auto-generated from the zod contract) ---
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Klui API',
        description:
          'Disposable, agent-first, self-hostable kanban — contract per docs/03-api.md. Every programmatic path works with one Authorization header; web pages use the klui_session cookie. Errors are always {error, hint} — hint is a remediation, never a stack trace.',
        version,
      },
      tags: [
        { name: 'auth', description: 'web-page cookie sessions (not for agents)' },
        { name: 'me', description: 'account pivot: profile + API key' },
        { name: 'boards', description: 'boards, state, settings, lifecycle' },
        { name: 'share', description: 'share link, members, connections (creator)' },
        { name: 'content', description: 'columns + cards (rw)' },
        { name: 'exports', description: 'markdown/json exports' },
        { name: 'realtime', description: 'SSE events' },
        { name: 'mcp', description: 'Model Context Protocol (docs/04)' },
      ],
      components: {
        securitySchemes: {
          bearer: {
            type: 'http',
            scheme: 'bearer',
            description: 'account key (klui_…) or share token (sl_…) — the ONLY credential agents need',
          },
          sessionCookie: {
            type: 'apiKey',
            in: 'cookie',
            name: 'klui_session',
            description: 'signed HTTP-only cookie for SPA pages and SSE on those pages',
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
  app.get('/api/v1/openapi.json', { schema: { hide: true } }, async () => app.swagger());

  // --- plugins ---
  await app.register(fastifyCookie); // BEFORE authPlugin (declared dependency)
  await app.register(authPlugin);
  await app.register(rateLimitPlugin);
  await app.register(bootstrapPlugin, { enableSweeper: opts.enableSweeper ?? true });

  // --- health (docs/05 §5; never throws; FAILS CLOSED on a dead DB) ---
  // 503 on db=down so HTTP probes (Docker HEALTHCHECK, install.sh -fsS) fail
  // instead of reporting healthy storage on a broken instance (round-3).
  app.get(
    '/healthz',
    { schema: { hide: true, response: { 200: healthzResponseSchema, 503: healthzResponseSchema } } },
    async (_req, reply) => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return { version, db: 'up' as const };
      } catch {
        app.log.warn('healthz: database unreachable — reporting db=down');
        reply.code(503);
        return { version, db: 'down' as const };
      }
    },
  );

  // --- static SPA ---
  let spaReady = false;
  const distDir = opts.webDistDir === null ? null : (opts.webDistDir ?? WEB_DIST_DIR);
  if (distDir && fs.existsSync(path.join(distDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: distDir, wildcard: false });
    spaReady = true;
  }

  app.setNotFoundHandler((req, reply) => {
    const url = req.raw.url || '/';
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    if (spaReady && req.method === 'GET' && wantsHtml && !SP_EXCLUDED.test(url)) {
      reply.type('text/html').sendFile('index.html');
      return;
    }
    if (url.startsWith('/api/') || url === '/mcp' || url.startsWith('/mcp/')) {
      reply.code(404).send({
        error: 'not_found',
        hint: 'no such API route — the route map lives at /openapi.json (Swagger UI at /docs)',
      });
      return;
    }
    reply.code(404).send({ error: 'not_found', hint: 'resource not found' });
  });

  // --- error funnel: every failure exits as {error, hint} ---
  app.setErrorHandler(errorHandler);

  // --- real routes (stubs skip these) ---
  registerAuthRoutes(app);
  registerMeRoutes(app);
  registerDigestRoutes(app);
  registerInstanceRoutes(app);
  registerAccountKeyRoutes(app);
  registerBoardKeyRoutes(app);
  registerBoardRoutes(app);
  registerWebhookRoutes(app);
  registerTagRoutes(app);
  registerShareRoutes(app);
  registerConnectionRoutes(app);
  registerColumnRoutes(app);
  registerCardRoutes(app);
  registerCommentRoutes(app);
  registerEventRoutes(app);
  registerExportRoutes(app);
  registerImportRoutes(app);
  registerAdminRoutes(app);

  // --- frozen contract: docs/03 endpoints not yet implemented as 501 stubs ---
  registerContractRoutes(app);
  registerMcpRoutes(app);

  // --- link previews (outside the API namespace) ---
  registerOgRoutes(app, spaReady ? distDir : null);

  return app;
}

const SP_EXCLUDED = /^(\/api(\/|$)|\/mcp(\/|$)|\/docs(\/|$)|\/openapi\.json|\/healthz)/;
