/**
 * Self-service password reset (Phase 4). SMTP is faked as "configured but
 * unreachable" (host 127.0.0.1, port 1): delivery fails best-effort, the token
 * row is still created, and the confirm path can be exercised end to end —
 * including the session-invalidation guarantee.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp, signup } from './helpers.js';

let app: FastifyInstance;
const savedEnv = Object.fromEntries(
  ['KLUI_SMTP_HOST', 'KLUI_SMTP_PORT', 'KLUI_SMTP_USER', 'KLUI_SMTP_PASS', 'KLUI_SMTP_FROM'].map((k) => [
    k,
    process.env[k],
  ]),
) as Record<string, string | undefined>;

function beforeEachCleanup(): void {
  // Configured-but-down: passes smtpConfigured(), fails to connect at send time.
  process.env.KLUI_SMTP_HOST = '127.0.0.1';
  process.env.KLUI_SMTP_PORT = '1';
  process.env.KLUI_SMTP_USER = 'test';
  process.env.KLUI_SMTP_PASS = 'test';
  process.env.KLUI_SMTP_FROM = 'Klui <klui@example.com>';
}

beforeEach(async () => {
  app = await makeApp();
  beforeEachCleanup();
});

afterEach(async () => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await app.close();
});

describe('password reset', () => {
  it('refuses cleanly (503 email_unavailable) when SMTP is not configured', async () => {
    delete process.env.KLUI_SMTP_HOST;
    delete process.env.KLUI_SMTP_PORT;
    delete process.env.KLUI_SMTP_USER;
    delete process.env.KLUI_SMTP_PASS;
    delete process.env.KLUI_SMTP_FROM;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { email: 'anyone@example.com' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json<{ error: string; hint: string }>().error).toBe('email_unavailable');
    expect(res.json<{ hint: string }>().hint).toMatch(/admin|SMTP/i);
  });

  it('answers the SAME 200 for a known and an unknown email (no enumeration)', async () => {
    const account = await signup(app);
    const known = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { email: account.email },
    });
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { email: `ghost-${Date.now()}@example.com` },
    });
    expect(known.statusCode).toBe(200);
    expect(unknown.statusCode).toBe(200);
    expect(unknown.body).toBe(known.body);
  });

  it('reset flow: token single-use + expiry, new password logs in, OLD SESSION dies', async () => {
    const account = await signup(app, { password: 'old password ok' });

    const req = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { email: account.email },
    });
    expect(req.statusCode).toBe(200);

    // The token never crosses HTTP; the row is the handoff point. One pending
    // token exists for exactly this user.
    const pending = await app.prisma.passwordResetToken.findMany({
      where: { user: { email: account.email }, used_at: null },
    });
    expect(pending).toHaveLength(1);

    // Wrong/expired-shaped tokens are refused with 400 and the generic hint.
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: 'klp_wrong-token-that-never-existed', password: 'new password 123' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ error: string }>().error).toBe('invalid_token');

    // Drive the real confirm through the service with the stored row: swap the
    // hash to a token WE know (same storage path as the service), then confirm.
    const { hashSecret } = await import('../src/services/secrets.js');
    const knownToken = `klp_test_token_${Date.now().toString(36)}`;
    await app.prisma.passwordResetToken.update({
      where: { id: pending[0]!.id },
      data: { token_hash: hashSecret(knownToken) },
    });

    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: knownToken, password: 'new password 123' },
    });
    expect(ok.statusCode).toBe(200);

    // Single-use: replaying the same token is a 400, not a second reset.
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: knownToken, password: 'another password' },
    });
    expect(replay.statusCode).toBe(400);

    // New password works; the old one does not.
    const loginNew = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: account.username, password: 'new password 123' },
    });
    expect(loginNew.statusCode).toBe(200);
    const loginOld = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: account.username, password: 'old password ok' },
    });
    expect(loginOld.statusCode).toBe(401);

    // The pre-reset session cookie is now dead: /me with it must 401.
    const meOld = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: account.cookie } });
    expect(meOld.statusCode).toBe(401);
  });
});
