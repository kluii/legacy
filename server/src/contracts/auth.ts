/**
 * Auth web-page routes (cookie sessions, never for agents — docs/03 "Credentials")
 * + GitHub OAuth (env-gated: GET /auth/github → 302; button hidden when unset).
 * All under the /api/v1 base. Shapes follow plan T1 semantics.
 */
import { z } from 'zod/v4';
import { errorSchema, type ContractRoute, uuidSchema } from './common.js';

export const signupBodySchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'letters, digits, underscores and dashes only')
    .describe('login name, 3–32 chars of [A-Za-z0-9_-]'),
  email: z.string().email().describe('stored but NOT verified in v1; no email ever sent (docs/01 §4.7)'),
  password: z.string().min(8).max(128).describe('plain at transport; stored as argon2id hash'),
});

export const userSchema = z.object({
  id: uuidSchema,
  username: z.string(),
  email: z.string().email().nullable().describe('null only for GitHub OAuth accounts pending completion'),
  is_instance_admin: z.boolean().describe('true only for the FIRST registered account'),
  created_at: z.string().datetime(),
});

export const loginBodySchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const githubCallbackQuerySchema = z.object({
  code: z.string().optional().describe('GitHub authorization code'),
  state: z.string().optional().describe('CSRF state — must match the state cookie'),
});

export const AUTH_ROUTES: ContractRoute[] = [
  {
    method: 'POST',
    path: '/auth/signup',
    summary:
      'Create an account (username + email + password); sets the signed session cookie. 201 → user echo.',
    tag: 'auth',
    minLevel: 'public',
    body: signupBodySchema,
    okStatus: 201,
    okSchema: userSchema,
    extraErrors: {
      '403': errorSchema.describe('signups gated: KLUI_SIGNUPS=invited and caller not invited'),
      '409': errorSchema.describe('username or email already taken (conflict)'),
    },
    sample: { username: 'agent_user', email: 'agent@example.com', password: 'sup3r-secret' },
  },
  {
    method: 'POST',
    path: '/auth/password-reset/request',
    summary:
      'Ask for a password reset link by email. The answer is IDENTICAL whether or not the address exists (no account enumeration). The token goes out by email only; needs all KLUI_SMTP_* vars, else 503.',
    tag: 'auth',
    minLevel: 'public',
    body: z.object({ email: z.string().email() }),
    okStatus: 200,
    okSchema: z
      .object({ ok: z.literal(true) })
      .describe('always the same shape — nothing reveals whether the email is registered'),
    extraErrors: {
      '503': errorSchema.describe(
        'email_unavailable: SMTP is not configured on this instance; ask the admin for a manual reset',
      ),
    },
    sample: { email: 'agent@example.com' },
  },
  {
    method: 'POST',
    path: '/auth/password-reset/confirm',
    summary:
      'Complete a password reset: {token, password}. Single-use, one-hour tokens; success invalidates every existing session of the account.',
    tag: 'auth',
    minLevel: 'public',
    body: z.object({
      token: z.string().min(1),
      password: z.string().min(8).max(128),
    }),
    okStatus: 200,
    okSchema: z.object({ ok: z.literal(true) }),
    extraErrors: {
      '400': errorSchema.describe(
        'invalid_token: token unknown, expired or already used — request a fresh link',
      ),
    },
    sample: { token: 'klp_…', password: 'new-sup3r-secret' },
  },
  {
    method: 'POST',
    path: '/auth/login',
    summary: 'Password login; sets the signed session cookie. 200 → user echo.',
    tag: 'auth',
    minLevel: 'public',
    body: loginBodySchema,
    okStatus: 200,
    okSchema: userSchema,
    extraErrors: {
      '401': errorSchema.describe('invalid_credentials: username or password is wrong'),
    },
    sample: { username: 'agent_user', password: 'sup3r-secret' },
  },
  {
    method: 'POST',
    path: '/auth/logout',
    summary: 'Clear the session cookie. 200 → {ok: true}.',
    tag: 'auth',
    minLevel: 'public',
    okStatus: 200,
    okSchema: z.object({ ok: z.literal(true) }),
  },
  {
    method: 'GET',
    path: '/auth/github',
    summary:
      "GitHub OAuth start → 302. Only when GitHub env credentials are configured, else 404 {error:'oauth_disabled'}.",
    tag: 'auth',
    minLevel: 'public',
    okStatus: 302,
    okSchema: z.void().describe('302 redirect to GitHub with a state cookie'),
    extraErrors: {
      '404': errorSchema.describe('GitHub OAuth not configured on this instance'),
    },
  },
  {
    method: 'GET',
    path: '/auth/github/callback',
    summary:
      'GitHub OAuth callback: validates state, links/creates the account, starts the session, redirects to the web UI.',
    tag: 'auth',
    minLevel: 'public',
    querystring: githubCallbackQuerySchema,
    okStatus: 302,
    okSchema: z.void().describe('302 redirect back to the SPA'),
    extraErrors: {
      '403': errorSchema.describe('state cookie mismatch / CSRF'),
    },
  },
];
