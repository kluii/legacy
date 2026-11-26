/**
 * Boot guard coverage (Phase 4): server.ts must refuse to boot in production
 * with a missing/weak session secret or a weak share secret — and the error must
 * NAME the variable so an operator fixes the right line in .env. Asserted by
 * spawning the real entrypoint (tsx src/server.ts), not by reading the code.
 *
 * Trap this test steps around: the generated Prisma client embeds
 * schemaEnvPath=`../../../server/.env` and injects that file at module load —
 * BEFORE the guard runs. A dev server/.env therefore masks a "missing" secret in
 * every local spawn. The missing-secret case hides the file for the spawn's
 * duration and restores it unconditionally afterwards.
 */
import { describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(TEST_DIR, '../src/server.ts');
/** Repo root: cwd there so dotenv does NOT pick up server/.env via cwd resolution. */
const REPO_ROOT = path.resolve(TEST_DIR, '../../..');
const SERVER_ENV = path.resolve(TEST_DIR, '../.env');
const SERVER_ENV_HIDDEN = `${SERVER_ENV}.test-hidden`;

function bootGuard(env: Record<string, string | undefined>): { status: number | null; stderr: string } {
  // Do NOT inherit process.env: the vitest process itself may carry secrets
  // (dotenv-loaded server/.env); undefined keys must truly be ABSENT.
  const childEnv: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '/tmp',
    PORT: '18923',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
  };
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) childEnv[key] = value;
  }
  const result = spawnSync('npx', ['tsx', SRC], {
    env: childEnv,
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 30_000,
    killSignal: 'SIGTERM',
  });
  return { status: result.status, stderr: String(result.stderr ?? '') + String(result.stdout ?? '') };
}

/** Hide server/.env for one spawn: simulates a deployment with no .env file at all. */
function withHiddenServerEnv(fn: () => void): void {
  const had = fs.existsSync(SERVER_ENV);
  if (had) fs.renameSync(SERVER_ENV, SERVER_ENV_HIDDEN);
  try {
    fn();
  } finally {
    if (had) fs.renameSync(SERVER_ENV_HIDDEN, SERVER_ENV);
  }
}

/** Async spawn variant for the "stays alive" case (caller kills after a delay). */
function spawnSyncGuardChild(env: Record<string, string>): ChildProcess {
  const childEnv: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '/tmp',
    PORT: '18923',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://unused:unused@127.0.0.1:1/unused',
    ...env,
  };
  return spawn('npx', ['tsx', SRC], { env: childEnv, cwd: REPO_ROOT });
}

describe('server boot guard (production)', () => {
  it('refuses to boot when KLUI_SESSION_SECRET is missing, and names it', () => {
    withHiddenServerEnv(() => {
      const { status, stderr } = bootGuard({
        NODE_ENV: 'production',
        KLUI_SESSION_SECRET: undefined,
      });
      expect(status).toBe(78);
      expect(stderr).toContain('KLUI_SESSION_SECRET');
    });
  });

  it('refuses to boot when KLUI_SESSION_SECRET is shorter than 16 chars, and names it', () => {
    const { status, stderr } = bootGuard({
      NODE_ENV: 'production',
      KLUI_SESSION_SECRET: 'too-short',
    });
    expect(status).toBe(78);
    expect(stderr).toContain('KLUI_SESSION_SECRET');
  });

  it('refuses to boot when KLUI_SHARE_SECRET is set but weak, and names it', () => {
    const { status, stderr } = bootGuard({
      NODE_ENV: 'production',
      KLUI_SESSION_SECRET: 'a-strong-enough-session-secret',
      KLUI_SHARE_SECRET: 'weak',
    });
    expect(status).toBe(78);
    expect(stderr).toContain('KLUI_SHARE_SECRET');
  });

  it('dev mode does not trip the production guard', async () => {
    // The child must be ALIVE after boot (an exit-78 would mean the guard fired).
    const code = await new Promise<number | null>((resolve) => {
      const child = spawnSyncGuardChild({ NODE_ENV: 'development', KLUI_SESSION_SECRET: 'x' });
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        resolve(child.exitCode);
      }, 4000);
      child.on('exit', (c) => {
        clearTimeout(timer);
        resolve(c);
      });
    });
    expect(code).not.toBe(78);
  }, 15_000);
});
