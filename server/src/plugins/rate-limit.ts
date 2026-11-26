import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { httpError } from '../lib/errors.js';

const WINDOW_MS = 60_000;
const WRITE_LIMIT = 30;
const READ_LIMIT = 120;

interface Bucket {
  windowStart: number;
  writes: number;
  reads: number;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MCP_WRITE_TOOLS = new Set([
  'create_board',
  'bulk_create_cards',
  'rename_column',
  'delete_column',
  'create_card',
  'add_comment',
  'update_card',
  'move_card',
  'delete_card',
  'add_column',
  'archive_board',
  'restore_board',
  'set_share_mode',
]); // delete_board removed from the MCP surface in round-3
const SKIP_PREFIXES = ['/healthz', '/docs', '/openapi.json', '/api/v1/openapi.json'];

function bucketKey(req: FastifyRequest): string | null {
  const cred = req.credential;
  if (!cred) {
    // Password guessing AND reset token guessing must be bounded too: key public
    // auth by client IP. Email in the reset request doubles as enumeration probe.
    if (/^\/api\/v1\/auth\/(login|signup|password-reset\/(request|confirm))$/.test(req.url.split('?')[0])) {
      const body = req.body as { username?: unknown; email?: unknown } | undefined;
      const probe = body?.username ?? body?.email;
      return `ip:${req.ip}:${typeof probe === 'string' ? probe : ''}`;
    }
    return null;
  }
  if (cred.kind === 'share') return `share:${cred.boardId}`;
  // Each board key gets its OWN write/read budget (round-4) — one noisy agent
  // must not throttle another.
  if (cred.kind === 'boardKey') return `boardKey:${cred.keyId}`;
  const userId = cred.user?.id;
  if (!userId) return null;
  return `${cred.kind}:${userId}`;
}

export const rateLimitPlugin = fp(
  async (app: FastifyInstance): Promise<void> => {
    const buckets = new Map<string, Bucket>();

    app.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
      if (SKIP_PREFIXES.some((prefix) => req.url.startsWith(prefix))) return;
      const key = bucketKey(req);
      if (!key) return;

      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || now - bucket.windowStart >= WINDOW_MS) {
        bucket = { windowStart: now, writes: 0, reads: 0 };
        buckets.set(key, bucket);
      }

      let isWrite = WRITE_METHODS.has(req.method);
      if (req.url.startsWith('/mcp') && req.method === 'POST') {
        const body = req.body as { method?: string; params?: { name?: string } } | undefined;
        isWrite =
          body?.method === 'tools/call' && typeof body.params?.name === 'string'
            ? MCP_WRITE_TOOLS.has(body.params.name)
            : false;
      }
      const used = isWrite ? bucket.writes : bucket.reads;
      const limit = isWrite ? WRITE_LIMIT : READ_LIMIT;
      if (used >= limit) {
        const retryAfter = Math.max(1, Math.ceil((bucket.windowStart + WINDOW_MS - now) / 1000));
        reply.header('Retry-After', String(retryAfter));
        throw httpError(
          429,
          'rate_limited',
          `${isWrite ? 'write' : 'read'} limit of ${limit}/min for this credential reached; retry in ${retryAfter}s`,
        );
      }
      if (isWrite) bucket.writes += 1;
      else bucket.reads += 1;

      if (buckets.size > 10_000) {
        for (const [k, b] of buckets) if (now - b.windowStart >= WINDOW_MS) buckets.delete(k);
      }
    });
  },
  { name: 'klui-rate-limit', dependencies: ['klui-auth'] },
);
