/**
 * Session cookie + credential resolution per docs/03 "Credentials":
 *
 *   Authorization: Bearer ***  → klui_<32b62> account key | klub_<32b62> board key | sl_<22b62> share token
 *   Cookie: klui_session       → signed HTTP-only JWT (jose), SameSite=Lax,
 *                                KLUI_SESSION_DAYS (default 30)
 *
 * All four credential kinds are fully resolved HERE (hash lookup + revocation /
 * expiry checks); the per-board LEVEL is then resolved server-side one layer up —
 * owner → creator, connection → captured level, share token → current link mode —
 * in services/access.ts. A credential is never trusted from client input.
 */
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import fp from 'fastify-plugin';
import type { PrismaClient } from '@prisma/client';
import { HttpError, httpError } from '../lib/errors.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';
import { hashSecret } from '../services/secrets.js';
import type { Level } from '../contracts/common.js';

export const SESSION_COOKIE_NAME = 'klui_session';

export interface SessionUser {
  id: string;
  username?: string;
}

/** What a credential resolves to. `level`/`boardId` fill in per-board in services/access.ts. */
export type Credential =
  | { kind: 'session'; user: SessionUser; boardId?: string; level?: Level }
  | { kind: 'key'; user: SessionUser | null; boardId?: string; level?: Level; keyLast4?: string }
  | { kind: 'boardKey'; boardId: string; level: Level; keyId: string; label?: string; last4?: string }
  | { kind: 'share'; boardId: string; level: Level; user?: SessionUser };

/** Who caused a persisted event. NULL in the events table = legacy/system. */
export interface Actor {
  kind: 'human' | 'agent';
  label: string;
  user_id?: string | null;
}

/** Map a resolved request credential to the event attribution tuple. */
export function credentialActor(req: { credential: Credential | null }): Actor | undefined {
  const credential = req.credential;
  if (!credential) return undefined;
  if (credential.kind === 'boardKey') {
    return { kind: 'agent', label: `board-key:${credential.last4 ?? ''}`, user_id: null };
  }
  if (credential.kind === 'key') {
    if (!credential.user) return undefined;
    return { kind: 'agent', label: `account-key:${credential.keyLast4 ?? ''}`, user_id: credential.user.id };
  }
  if (credential.kind === 'share') {
    return credential.user
      ? { kind: 'human', label: credential.user.username ?? 'anonymous', user_id: credential.user.id }
      : { kind: 'human', label: 'anonymous', user_id: null };
  }
  return { kind: 'human', label: credential.user.username ?? 'unknown', user_id: credential.user.id };
}

declare module 'fastify' {
  interface FastifyRequest {
    credential: Credential | null;
  }
}

const LEVEL_RANK: Record<Level, number> = { ro: 0, rw: 1, creator: 2 };

/** creator ≥ rw ≥ ro (docs/03). */
export function levelAtLeast(has: Level, need: Level): boolean {
  return LEVEL_RANK[has] >= LEVEL_RANK[need];
}

const encoder = new TextEncoder();

/** HS256 secret for session cookies — KLUI_SESSION_SECRET; NO fallback in production. */
function sessionSecret(log?: FastifyBaseLogger): Uint8Array {
  const env = process.env.KLUI_SESSION_SECRET;
  if (env && env.length >= 16) return encoder.encode(env);
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'KLUI_SESSION_SECRET must be set to at least 16 characters in production (server.ts enforces it at boot)',
    );
  }
  log?.warn('KLUI_SESSION_SECRET not set — using an insecure dev fallback; set it for anything non-local');
  return encoder.encode('klui-dev-only-insecure-session-secret-fallback');
}

function sessionMaxAgeSeconds(): number {
  const days = Number.parseInt(process.env.KLUI_SESSION_DAYS ?? '30', 10);
  return (Number.isFinite(days) && days > 0 ? days : 30) * 86400;
}

/** Sign + set the session cookie. */
export async function startSession(reply: FastifyReply, userId: string, username?: string): Promise<void> {
  const token = await new SignJWT({ username })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${sessionMaxAgeSeconds()}s`)
    .sign(sessionSecret());
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: sessionMaxAgeSeconds(),
  });
}

export function clearSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax' });
}

/**
 * resolveCredential(authHeader, cookie) — docs/03 credential table:
 *  - Bearer klui_… (account key) → SHA-256 the token, find the active AccountKey;
 *    the user comes from the key. Revoked keys 401; unknown keys → null.
 *  - Bearer klub_… (board key)  → one-board reach at its stored level; revoked or
 *    expired keys 401 with a reissue hint.
 *  - Bearer sl_… (share token)  → hash + find board by share_token_hash; level =
 *    the link's CURRENT mode. A hash matching previous_share_token_hash 404s with
 *    the "link was regenerated" hint, so stale links get a remediation, not a mystery.
 *  - Cookie (session)           → verify the signed JWT.
 * Anything else → null (no credential).
 */
async function verifySession(
  sessionCookie: string | undefined,
  log?: FastifyBaseLogger,
  prisma: PrismaClient = defaultPrisma,
): Promise<SessionUser | null> {
  if (!sessionCookie) return null;
  try {
    const { payload } = await jwtVerify(sessionCookie, sessionSecret(log));
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;
    // A password reset invalidates every session issued BEFORE
    // users.password_changed_at: compare the JWT iat against it. One indexed PK
    // read per cookie-authenticated call — deliberate cost for a real guarantee.
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { username: true, password_changed_at: true },
    });
    if (!user) return null; // deleted account → session dies with it
    if (user.password_changed_at) {
      const iatMs = typeof payload.iat === 'number' ? payload.iat * 1000 : 0;
      // <=, not <: JWT iat has second granularity, and a reset can land in the
      // same second the session was issued. Killing that session too is the
      // safe side (worst case: one extra login for the account doing the reset).
      if (iatMs <= user.password_changed_at.getTime()) return null;
    }
    return {
      id: payload.sub,
      username: user.username || undefined,
    };
  } catch {
    return null; // invalid/expired session → treated as anonymous
  }
}

export async function resolveCredential(
  authHeader?: string,
  sessionCookie?: string,
  log?: FastifyBaseLogger,
  prisma: PrismaClient = defaultPrisma,
): Promise<Credential | null> {
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token.length === 0) return null;

    if (token.startsWith('klui_')) {
      const keyHash = hashSecret(token);
      const key = await prisma.accountKey.findUnique({
        where: { key_hash: keyHash },
        include: { user: true },
      });
      if (!key) return null;
      if (key.revoked_at) {
        throw httpError(
          401,
          'invalid_credential',
          'this account key was revoked or regenerated; copy the current key from the account panel',
        );
      }
      await prisma.accountKey.update({ where: { id: key.id }, data: { last_used_at: new Date() } });
      return { kind: 'key', user: { id: key.user.id, username: key.user.username }, keyLast4: key.last4 };
    }

    if (token.startsWith('klub_')) {
      // Board-scoped agent key (round-4): reaches exactly ONE board at its level.
      const boardKey = await prisma.boardKey.findUnique({ where: { key_hash: hashSecret(token) } });
      if (!boardKey) return null;
      if (boardKey.revoked_at) {
        throw httpError(
          401,
          'invalid_credential',
          'this board key was revoked; ask the board creator for a fresh one',
        );
      }
      if (boardKey.expires_at && boardKey.expires_at.getTime() < Date.now()) {
        throw httpError(
          401,
          'invalid_credential',
          'this board key has expired; ask the board creator to extend or reissue it',
        );
      }
      await prisma.boardKey.update({ where: { id: boardKey.id }, data: { last_used_at: new Date() } });
      return {
        kind: 'boardKey',
        boardId: boardKey.board_id,
        level: boardKey.level,
        keyId: boardKey.id,
        last4: boardKey.last4,
      };
    }

    if (token.startsWith('sl_')) {
      const tokenHash = hashSecret(token);
      const board = await prisma.board.findUnique({ where: { share_token_hash: tokenHash } });
      if (board) {
        const sessionUser = await verifySession(sessionCookie, log, prisma);
        return {
          kind: 'share',
          boardId: board.id,
          level: board.share_mode,
          ...(sessionUser ? { user: sessionUser } : {}),
        };
      }
      const stale = await prisma.board.findUnique({ where: { previous_share_token_hash: tokenHash } });
      if (stale) {
        throw httpError(404, 'not_found', 'share link was regenerated; ask the creator for the current link');
      }
      log?.debug('unknown share token rejected');
      return null;
    }

    log?.debug('unknown bearer credential scheme rejected');
    return null;
  }

  const sessionUser = await verifySession(sessionCookie, log, prisma);
  if (sessionUser) return { kind: 'session', user: sessionUser };
  return null;
}

const FORBIDDEN_HINTS = {
  ro: 'this credential cannot see this board (or it does not exist for you)',
  rw: 'this board connection is read-only; ask the creator for write access',
  creator: 'this action is restricted to the board creator',
} as const;

const MISSING_CREDENTIAL_HINT =
  "missing or invalid credential; programmatic paths need 'Authorization: Bearer <account key or share token>', web pages use the klui_session cookie (docs/03)";

/**
 * Requires the caller to hold at least `level` on the addressed board: 401 without
 * credentials, 403 on an explicitly insufficient level. The per-board level is set
 * on the credential by the services (services/access.ts `resolveBoardAccess`) before
 * this guard runs — never from client-provided ownership. A credential with no
 * level yet fails open HERE; the service is the real gate.
 */
export function requireLevel(level: Level): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (req /* , reply */) => {
    const cred = req.credential;
    if (!cred) throw httpError(401, 'invalid_credential', MISSING_CREDENTIAL_HINT);
    if (cred.level && !levelAtLeast(cred.level, level)) {
      throw httpError(403, 'forbidden', FORBIDDEN_HINTS[level]);
    }
  };
}

/** Creator-only guard. Level resolution lives in services/access.ts, as above. */
export function requireCreator(): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (req) => {
    const cred = req.credential;
    if (!cred) throw httpError(401, 'invalid_credential', MISSING_CREDENTIAL_HINT);
    if (cred.level && !levelAtLeast(cred.level, 'creator')) {
      throw httpError(403, 'forbidden', FORBIDDEN_HINTS.creator);
    }
  };
}

export const authPlugin = fp(
  async (app: FastifyInstance): Promise<void> => {
    app.decorateRequest('credential', null);

    app.addHook('onRequest', async (req: FastifyRequest) => {
      req.credential = await resolveCredential(
        req.headers.authorization,
        req.cookies?.[SESSION_COOKIE_NAME],
        app.log,
        app.prisma,
      );

      // Cookie-authenticated writes must come from the same origin (docs/02 §5).
      const write = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
      const origin = req.headers.origin;
      if (write && req.credential?.kind === 'session' && origin) {
        try {
          if (new URL(origin).host !== req.headers.host) {
            throw httpError(
              403,
              'forbidden',
              'cross-origin cookie request rejected; call the API from the Klui origin',
            );
          }
        } catch (err) {
          if (err instanceof HttpError) throw err;
          throw httpError(403, 'forbidden', 'invalid Origin header on a cookie-authenticated write');
        }
      }
    });

    // docs/03: every response carries X-Klui-Level when a level is resolved.
    app.addHook('onSend', async (req, reply) => {
      if (req.credential?.level) reply.header('X-Klui-Level', req.credential.level);
    });
  },
  { name: 'klui-auth', dependencies: ['@fastify/cookie'] },
);
