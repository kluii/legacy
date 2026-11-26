import { randomBytes } from 'node:crypto';
import { GitHub } from 'arctic';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import { baseUrl } from '../lib/base-url.js';
import { httpError } from '../lib/errors.js';
import { schemaFor } from './schema.js';
import { userEcho } from '../lib/serialize.js';
import { clearSession, startSession } from '../plugins/auth.js';
import {
  assertSignupAllowed,
  createUser,
  findUserNameAvailable,
  findUserByUsername,
  verifyPassword,
} from '../services/users.js';
import { signupBodySchema, loginBodySchema, githubCallbackQuerySchema } from '../contracts/auth.js';
import {
  assertResetDeliveryConfigured,
  confirmPasswordReset,
  requestPasswordReset,
} from '../services/password-reset.js';

const OAUTH_STATE_COOKIE = 'klui_oauth_state';
const OAUTH_STATE_MAX_AGE = 600;

function oauthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.KLUI_GITHUB_CLIENT_ID;
  const clientSecret = process.env.KLUI_GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

interface GithubProfile {
  id: number;
  login: string;
  email: string | null;
}

async function githubGet<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'klui',
    },
  });
  if (!res.ok) {
    throw httpError(502, 'oauth_failed', `GitHub ${path} returned ${res.status}; restart the sign-in flow`);
  }
  return (await res.json()) as T;
}

async function githubProfile(token: string): Promise<{ profile: GithubProfile; email: string | null }> {
  const profile = await githubGet<GithubProfile>('/user', token);
  let email: string | null = null;
  try {
    const emails = await githubGet<{ email: string | null; primary: boolean; verified: boolean }[]>(
      '/user/emails',
      token,
    );
    email = emails.find((e) => e.primary && e.verified && e.email)?.email ?? null;
  } catch {
    email = null;
  }
  // Only verified emails may link to an existing account (docs/01 §4.7 + plan T1).
  void profile.email;
  return { profile, email };
}

export function registerAuthRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/auth/signup',
    { schema: schemaFor('POST', '/api/v1/auth/signup') },
    async (req, reply) => {
      const body = req.body as z.infer<typeof signupBodySchema>;
      const user = await createUser(app.prisma, body);
      await startSession(reply, user.id, user.username);
      return reply.code(201).send(userEcho(user));
    },
  );

  app.post('/api/v1/auth/login', { schema: schemaFor('POST', '/api/v1/auth/login') }, async (req, reply) => {
    const body = req.body as z.infer<typeof loginBodySchema>;
    const user = await findUserByUsername(app.prisma, body.username);
    if (!user || !(await verifyPassword(user, body.password))) {
      throw httpError(401, 'invalid_credentials', 'username or password is wrong');
    }
    await startSession(reply, user.id, user.username);
    return reply.code(200).send(userEcho(user));
  });

  app.post(
    '/api/v1/auth/logout',
    { schema: schemaFor('POST', '/api/v1/auth/logout') },
    async (_req, reply) => {
      clearSession(reply);
      return reply.code(200).send({ ok: true });
    },
  );

  // Self-service reset: ALWAYS 200 with the same shape (no account enumeration);
  // refuses cleanly before touching anything when SMTP is not configured.
  app.post(
    '/api/v1/auth/password-reset/request',
    { schema: schemaFor('POST', '/api/v1/auth/password-reset/request') },
    async (req) => {
      const { email } = req.body as { email: string };
      assertResetDeliveryConfigured();
      await requestPasswordReset(app.prisma, email, app.log);
      return { ok: true };
    },
  );

  app.post(
    '/api/v1/auth/password-reset/confirm',
    { schema: schemaFor('POST', '/api/v1/auth/password-reset/confirm') },
    async (req) => {
      const body = req.body as { token: string; password: string };
      await confirmPasswordReset(app.prisma, body);
      return { ok: true };
    },
  );

  app.get('/api/v1/auth/github', { schema: schemaFor('GET', '/api/v1/auth/github') }, async (req, reply) => {
    const config = oauthConfig();
    if (!config) {
      throw httpError(
        404,
        'oauth_disabled',
        'GitHub OAuth is not configured; set KLUI_GITHUB_CLIENT_ID and KLUI_GITHUB_CLIENT_SECRET to enable it',
      );
    }
    const state = randomBytes(24).toString('base64url');
    const redirectUri = `${baseUrl(req)}/api/v1/auth/github/callback`;
    const github = new GitHub(config.clientId, config.clientSecret, redirectUri);
    const url = github.createAuthorizationURL(state, ['read:user', 'user:email']);
    reply.setCookie(OAUTH_STATE_COOKIE, state, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: OAUTH_STATE_MAX_AGE,
    });
    return reply.redirect(url.toString(), 302);
  });

  app.get(
    '/api/v1/auth/github/callback',
    { schema: schemaFor('GET', '/api/v1/auth/github/callback') },
    async (req, reply) => {
      const config = oauthConfig();
      if (!config) {
        throw httpError(
          404,
          'oauth_disabled',
          'GitHub OAuth is not configured; set KLUI_GITHUB_CLIENT_ID and KLUI_GITHUB_CLIENT_SECRET to enable it',
        );
      }
      const query = req.query as z.infer<typeof githubCallbackQuerySchema>;
      const cookieState = req.cookies?.[OAUTH_STATE_COOKIE];
      reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
      if (!query.code || !query.state || !cookieState || query.state !== cookieState) {
        throw httpError(
          403,
          'forbidden',
          'OAuth state mismatch or missing code; restart the GitHub sign-in flow',
        );
      }

      const redirectUri = `${baseUrl(req)}/api/v1/auth/github/callback`;
      const github = new GitHub(config.clientId, config.clientSecret, redirectUri);
      let accessToken: string;
      try {
        const tokens = await github.validateAuthorizationCode(query.code);
        accessToken = tokens.accessToken();
      } catch {
        throw httpError(403, 'forbidden', 'GitHub rejected the authorization code; restart the sign-in flow');
      }

      const { profile, email } = await githubProfile(accessToken);
      let user = await app.prisma.user.findUnique({ where: { github_id: profile.id } });

      if (!user && email) {
        const byEmail = await app.prisma.user.findUnique({ where: { email } });
        if (byEmail) {
          if (byEmail.github_id != null && byEmail.github_id !== profile.id) {
            throw httpError(409, 'conflict', 'this email is linked to a different GitHub account');
          }
          user = await app.prisma.user.update({ where: { id: byEmail.id }, data: { github_id: profile.id } });
        }
      }

      if (!user) {
        assertSignupAllowed(profile.login, email);
        const username = await findUserNameAvailable(app.prisma, profile.login);
        const first = (await app.prisma.user.count()) === 0;
        user = await app.prisma.user.create({
          data: {
            username,
            email,
            github_id: profile.id,
            password_hash: null,
            is_instance_admin: first,
          },
        });
      }

      await startSession(reply, user.id, user.username);
      return reply.redirect(`${baseUrl(req)}/boards`, 302);
    },
  );
}
