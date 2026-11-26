import type { PrismaClient, BoardKey } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import { generateBoardKey, hashSecret } from './secrets.js';

/**
 * Board-scoped agent credentials (round-4, audit P1): the creator issues a
 * klub_ token bound to ONE board at ro|rw, optionally with a TTL. REST-only —
 * MCP keeps requiring the account key (route/mcp.ts rejects klub_).
 */
export const BOARD_KEY_CAP = 20;

export interface IssueBoardKeyInput {
  level: 'ro' | 'rw';
  label?: string | null;
  expires_in_days?: number | null;
}

export interface IssuedBoardKey {
  plaintext: string;
  row: BoardKey;
}

export async function issueBoardKey(
  prisma: PrismaClient,
  boardId: string,
  issuerId: string,
  input: IssueBoardKeyInput,
): Promise<IssuedBoardKey> {
  const active = await prisma.boardKey.count({ where: { board_id: boardId, revoked_at: null } });
  if (active >= BOARD_KEY_CAP) {
    throw httpError(
      409,
      'cap_reached',
      `a board holds at most ${BOARD_KEY_CAP} active agent keys; revoke one to mint another`,
    );
  }
  const plaintext = generateBoardKey();
  const expires_at = input.expires_in_days ? new Date(Date.now() + input.expires_in_days * 86400_000) : null;
  const row = await prisma.boardKey.create({
    data: {
      board_id: boardId,
      user_id: issuerId,
      key_hash: hashSecret(plaintext),
      last4: plaintext.slice(-4),
      level: input.level,
      label: input.label ?? null,
      expires_at,
    },
  });
  return { plaintext, row };
}

export function boardKeyView(row: BoardKey) {
  return {
    id: row.id,
    level: row.level,
    label: row.label,
    last4: row.last4,
    created_at: row.created_at.toISOString(),
    last_used_at: row.last_used_at ? row.last_used_at.toISOString() : null,
    expires_at: row.expires_at ? row.expires_at.toISOString() : null,
    revoked_at: row.revoked_at ? row.revoked_at.toISOString() : null,
  };
}

export async function listBoardKeys(prisma: PrismaClient, boardId: string) {
  const rows = await prisma.boardKey.findMany({
    where: { board_id: boardId },
    orderBy: { created_at: 'desc' },
  });
  return rows.map(boardKeyView);
}

export async function revokeBoardKey(prisma: PrismaClient, boardId: string, keyId: string) {
  const res = await prisma.boardKey.updateMany({
    where: { id: keyId, board_id: boardId, revoked_at: null },
    data: { revoked_at: new Date() },
  });
  if (res.count === 0) {
    throw httpError(
      404,
      'not_found',
      'no such active board key — GET /boards/:id/keys lists the current ones',
    );
  }
  return { revoked: true as const, id: keyId };
}
