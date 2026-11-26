import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { cookiesFrom, makeApp, signup, unique } from './helpers.js';

let app: FastifyInstance;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(async () => {
  for (const key of ['KLUI_SIGNUPS', 'KLUI_INVITED', 'KLUI_GITHUB_CLIENT_ID', 'KLUI_GITHUB_CLIENT_SECRET']) {
    savedEnv[key] = process.env[key];
  }
  app = await makeApp();
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

afterAll(async () => {
  await app.close();
});

describe('password auth', () => {
  it('signs up: 201 user echo without password, session cookie set', async () => {
    const username = unique('signup');
    const email = `${username}@example.com`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username, email, password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json<Record<string, unknown>>();
    expect(body.username).toBe(username);
    expect(body.email).toBe(email);
    expect(typeof body.id).toBe('string');
    expect(body).not.toHaveProperty('password');
    expect(body).not.toHaveProperty('password_hash');
    const cookies = cookiesFrom(res);
    expect(cookies).toContain('klui_session=');
  });

  it('rejects a duplicate username with 409 conflict + actionable hint', async () => {
    const account = await signup(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        username: account.username,
        email: `${unique('other')}@example.com`,
        password: 'correct horse battery',
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'conflict', hint: 'username is taken' });
  });

  it('rejects a duplicate email with 409 conflict', async () => {
    const account = await signup(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: { username: unique('other'), email: account.email, password: 'correct horse battery' },
    });
    expect(res.statusCode).toBe(409);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('conflict');
    expect(body.hint).toContain('email');
  });

  it('logs in and returns the profile with the cookie', async () => {
    const account = await signup(app);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: account.username, password: account.password },
    });
    expect(login.statusCode).toBe(200);
    const cookie = cookiesFrom(login);
    expect(cookie).toContain('klui_session=');

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    const body = me.json<Record<string, unknown>>();
    expect(body.username).toBe(account.username);
    expect(body.email).toBe(account.email);
    expect(body.is_instance_admin).toBe(account.is_instance_admin);
    expect(body.key).toBeNull();
  });

  it('rejects a wrong password with 401 invalid_credentials and exact hint', async () => {
    const account = await signup(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: account.username, password: 'definitely wrong' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'invalid_credentials', hint: 'username or password is wrong' });
  });

  it('clears the session on logout', async () => {
    const account = await signup(app);
    const out = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: account.cookie },
    });
    expect(out.statusCode).toBe(200);
    expect(out.json()).toEqual({ ok: true });
    expect(cookiesFrom(out)).not.toContain('klui_session=');
    const raw = out.headers['set-cookie'];
    expect(String(Array.isArray(raw) ? raw[0] : raw)).toMatch(/klui_session=;|Max-Age=0/i);
  });

  it('makes only the first ever account an instance admin', async () => {
    const before = await app.prisma.user.count();
    const first = await signup(app);
    const second = await signup(app);
    expect(first.is_instance_admin).toBe(before === 0);
    expect(second.is_instance_admin).toBe(false);
  });

  it('blocks a non-invited signup when KLUI_SIGNUPS=invited', async () => {
    const invitedName = unique('invited');
    process.env.KLUI_SIGNUPS = 'invited';
    process.env.KLUI_INVITED = invitedName;
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        username: unique('nope'),
        email: `${unique('nope')}@example.com`,
        password: 'correct horse battery',
      },
    });
    expect(blocked.statusCode).toBe(403);
    const body = blocked.json<{ error: string; hint: string }>();
    expect(body.error).toBe('forbidden');
    expect(body.hint.toLowerCase()).toContain('invite');

    const allowed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        username: invitedName,
        email: `${invitedName}@example.com`,
        password: 'correct horse battery',
      },
    });
    expect(allowed.statusCode).toBe(201);
  });
});

describe('GitHub OAuth', () => {
  it('returns 404 oauth_disabled when env is unset', async () => {
    delete process.env.KLUI_GITHUB_CLIENT_ID;
    delete process.env.KLUI_GITHUB_CLIENT_SECRET;
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    expect(res.statusCode).toBe(404);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('oauth_disabled');
    expect(body.hint.length).toBeGreaterThan(0);
  });

  it('redirects to GitHub with a state cookie when configured', async () => {
    process.env.KLUI_GITHUB_CLIENT_ID = 'client-id';
    process.env.KLUI_GITHUB_CLIENT_SECRET = 'client-secret';
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    expect(res.statusCode).toBe(302);
    const location = new URL(String(res.headers.location));
    expect(location.hostname).toBe('github.com');
    expect(location.searchParams.get('state')).toBeTruthy();
    expect(cookiesFrom(res)).toContain('klui_oauth_state=');
  });

  it('rejects a callback with a bogus state', async () => {
    process.env.KLUI_GITHUB_CLIENT_ID = 'client-id';
    process.env.KLUI_GITHUB_CLIENT_SECRET = 'client-secret';
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/github/callback?code=abc&state=bogus',
      headers: { cookie: 'klui_oauth_state=real' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json<{ error: string }>().error).toBe('forbidden');
  });

  it('creates the account on a valid callback and starts a session', async () => {
    process.env.KLUI_GITHUB_CLIENT_ID = 'client-id';
    process.env.KLUI_GITHUB_CLIENT_SECRET = 'client-secret';
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    const state = new URL(String(start.headers.location)).searchParams.get('state') as string;
    const stateCookie = cookiesFrom(start);

    const login = unique('gh');
    const githubId = Math.floor(Math.random() * 1_000_000_000) + 1;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('github.com/login/oauth/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'gh-token', token_type: 'bearer', scope: 'read:user user:email' }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        }
        if (url.endsWith('/user/emails')) {
          return new Response(
            JSON.stringify([{ email: `${login}@example.com`, primary: true, verified: true }]),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        }
        if (url.endsWith('/user')) {
          return new Response(JSON.stringify({ id: githubId, login, email: null }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        throw new Error(`unexpected fetch ${url}`);
      }),
    );

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`,
      headers: { cookie: stateCookie },
    });
    expect(res.statusCode).toBe(302);
    const cookie = cookiesFrom(res);
    expect(cookie).toContain('klui_session=');

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    const profile = me.json<{ username: string; email: string }>();
    expect(profile.username.startsWith(login)).toBe(true);
    expect(profile.email).toBe(`${login}@example.com`);
  });

  it('creates an OAuth account with email null when GitHub exposes no verified email', async () => {
    process.env.KLUI_GITHUB_CLIENT_ID = 'client-id';
    process.env.KLUI_GITHUB_CLIENT_SECRET = 'client-secret';
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/github' });
    const state = new URL(String(start.headers.location)).searchParams.get('state') as string;
    const stateCookie = cookiesFrom(start);

    const login = unique('noemail');
    const githubId = Math.floor(Math.random() * 1_000_000_000) + 1;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('github.com/login/oauth/access_token')) {
          return new Response(
            JSON.stringify({ access_token: 'gh-token', token_type: 'bearer', scope: 'read:user' }),
            {
              status: 200,
              headers: { 'content-type': 'application/json' },
            },
          );
        }
        if (url.endsWith('/user/emails')) {
          return new Response(JSON.stringify([{ email: null, primary: true, verified: false }]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.endsWith('/user')) {
          return new Response(JSON.stringify({ id: githubId, login, email: null }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        throw new Error(`unexpected fetch ${url}`);
      }),
    );

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`,
      headers: { cookie: stateCookie },
    });
    expect(res.statusCode).toBe(302);
    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookiesFrom(res) } });
    expect(me.statusCode).toBe(200);
    expect(me.json<{ email: string | null }>().email).toBeNull();
  });
});
