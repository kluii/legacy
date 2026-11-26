import { createHash, createHmac, randomBytes } from 'node:crypto';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function base62(bytes: Buffer, length: number): string {
  let n = BigInt(`0x${bytes.toString('hex')}`);
  let out = '';
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out;
    n /= 62n;
  }
  while (out.length < length) out = `0${out}`;
  return out.slice(-length);
}

/**
 * Share-secret resolution, FAIL-CLOSED (round-3 fix, audit §A):
 * - an empty/whitespace KLUI_SHARE_SECRET is treated as UNSET (docker-compose
 *   passes "${KLUI_SHARE_SECRET:-}" when unset — before this fix the empty
 *   string won over the strong session secret, making share links derivable
 *   from a public board id + version alone);
 * - falls back to KLUI_SESSION_SECRET, which server.ts requires in production;
 * - in production with NO usable secret this throws instead of using the dev
 *   fallback string.
 */
function shareSecret(): string {
  const explicit = process.env.KLUI_SHARE_SECRET?.trim();
  if (explicit) return explicit;
  const session = process.env.KLUI_SESSION_SECRET?.trim();
  if (session) return session;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'KLUI_SHARE_SECRET / KLUI_SESSION_SECRET missing — refusing to derive share links from an insecure fallback (set KLUI_SESSION_SECRET in production)',
    );
  }
  return 'klui-dev-only-insecure-share-secret-fallback';
}

/**
 * Share tokens are derived (HMAC of board id + version) so the creator can
 * recover the current URL while only the SHA-256 hash is persisted. Rotating
 * share_version makes the old token unresolvable.
 */
export function deriveShareToken(boardId: string, version: number): string {
  const digest = createHmac('sha256', shareSecret()).update(`${boardId}:${version}`).digest();
  return `sl_${base62(digest, 22)}`;
}

export function hashSecret(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateAccountKey(): string {
  return `klui_${base62(randomBytes(32), 32)}`;
}

/** Board-scoped agent token (round-4): klub_ + 32 base62 chars, hashed at rest. */
export function generateBoardKey(): string {
  return `klub_${base62(randomBytes(32), 32)}`;
}
