import { afterEach, describe, expect, it } from 'vitest';
import { deriveShareToken } from '../src/services/secrets.js';

const savedEnv: Record<string, string | undefined> = {};

function withEnv(overrides: Record<string, string | undefined>, fn: () => void): void {
  for (const [key, value] of Object.entries(overrides)) {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
      delete savedEnv[key];
    }
  }
}

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete savedEnv[key];
  }
});

/**
 * Round-3 fail-closed secrets (audit §A, executable check mirrored from
 * verify-findings.mjs): an EMPTY share secret must behave like an UNSET one,
 * an explicit one must win, and production without usable material must refuse.
 */
describe('share secret resolution', () => {
  it('treats an EMPTY KLUI_SHARE_SECRET as unset and falls back to the session secret', () => {
    withEnv({ KLUI_SHARE_SECRET: '', KLUI_SESSION_SECRET: 'session-secret-A', NODE_ENV: 'test' }, () => {
      const emptyShare = deriveShareToken('11111111-1111-4111-8111-111111111111', 3);
      withEnv(
        { KLUI_SHARE_SECRET: undefined, KLUI_SESSION_SECRET: 'session-secret-A', NODE_ENV: 'test' },
        () => {
          const unsetShare = deriveShareToken('11111111-1111-4111-8111-111111111111', 3);
          expect(emptyShare).toBe(unsetShare);
        },
      );
    });
  });

  it('a NON-EMPTY KLUI_SHARE_SECRET changes the derived token', () => {
    withEnv({ KLUI_SHARE_SECRET: '', KLUI_SESSION_SECRET: 'session-secret-A', NODE_ENV: 'test' }, () => {
      const fallback = deriveShareToken('22222222-2222-4222-8222-222222222222', 1);
      withEnv(
        {
          KLUI_SHARE_SECRET: 'explicit-share-secret-0123456789',
          KLUI_SESSION_SECRET: 'session-secret-A',
          NODE_ENV: 'test',
        },
        () => {
          const explicit = deriveShareToken('22222222-2222-4222-8222-222222222222', 1);
          expect(explicit).not.toBe(fallback);
          expect(explicit).toMatch(/^sl_[A-Za-z0-9]{22}$/);
        },
      );
    });
  });

  it('production without ANY usable secret refuses to derive (fail closed)', () => {
    withEnv({ NODE_ENV: 'production', KLUI_SESSION_SECRET: undefined, KLUI_SHARE_SECRET: undefined }, () => {
      expect(() => deriveShareToken('33333333-3333-4333-8333-333333333333', 1)).toThrow(
        /refusing to derive/i,
      );
    });
  });

  it('production with an explicit empty share secret still falls back to the (required) session secret', () => {
    withEnv(
      {
        NODE_ENV: 'production',
        KLUI_SESSION_SECRET: 'production-session-secret-32+',
        KLUI_SHARE_SECRET: '   ',
      },
      () => {
        expect(deriveShareToken('44444444-4444-4444-8444-444444444444', 1)).toMatch(/^sl_/);
      },
    );
  });
});
