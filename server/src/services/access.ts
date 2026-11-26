import type { Board, PrismaClient } from '@prisma/client';
import type { Level } from '../contracts/common.js';
import type { Credential } from '../plugins/auth.js';
import { httpError } from '../lib/errors.js';

export interface BoardAccess {
  board: Board;
  level: Level;
  userId: string | null;
}

const NOT_FOUND_HINT =
  'board does not exist for this credential; call GET /boards to see the boards you can access';

export function boardNotFound(): never {
  throw httpError(404, 'not_found', NOT_FOUND_HINT);
}

/**
 * Resolve a credential's level on one board, SERVER-SIDE (docs/02 §5):
 * owner → creator · connection → captured level · share token → current link mode.
 * A credential for board A never reaches board B.
 */
export async function resolveBoardAccess(
  prisma: PrismaClient,
  credential: Credential | null,
  boardId: string,
): Promise<BoardAccess> {
  if (!credential)
    throw httpError(401, 'invalid_credential', 'missing credential; send Authorization: Bearer or sign in');

  if (credential.kind === 'share') {
    if (credential.boardId !== boardId) boardNotFound();
    const board = await prisma.board.findUnique({ where: { id: boardId } });
    if (!board) boardNotFound();
    return { board, level: board.share_mode, userId: credential.user?.id ?? null };
  }

  if (credential.kind === 'boardKey') {
    // Round-4: a board-scoped key reaches EXACTLY its board — any other id is a
    // silent not_found (never a cross-board leak).
    if (credential.boardId !== boardId) boardNotFound();
    const board = await prisma.board.findUnique({ where: { id: boardId } });
    if (!board) boardNotFound();
    return { board, level: credential.level, userId: null };
  }

  const userId = credential.user?.id;
  if (!userId) boardNotFound();

  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) boardNotFound();

  if (board.owner_id === userId) {
    return { board, level: 'creator', userId };
  }

  const connection = await prisma.connection.findUnique({
    where: { user_id_board_id: { user_id: userId, board_id: boardId } },
  });
  if (!connection) boardNotFound();

  return { board, level: connection.level, userId };
}

const LEVEL_RANK: Record<Level, number> = { ro: 0, rw: 1, creator: 2 };

export function levelAtLeast(has: Level, need: Level): boolean {
  return LEVEL_RANK[has] >= LEVEL_RANK[need];
}

export function assertLevel(access: BoardAccess, need: Level): void {
  if (levelAtLeast(access.level, need)) return;
  if (need === 'creator') {
    throw httpError(403, 'forbidden', 'this action is restricted to the board creator');
  }
  throw httpError(403, 'forbidden', 'this board connection is read-only; ask the creator for write access');
}

/** Writes are never allowed on an ARCHIVED board (docs/01 §2). */
export function assertWritable(access: BoardAccess): void {
  if (access.board.archived_at) {
    throw httpError(403, 'forbidden', 'board is archived; restore it before making changes');
  }
}

/** Mark the request's resolved level so the X-Klui-Level header is emitted. */
export function applyAccessToRequest(req: { credential: Credential | null }, access: BoardAccess): void {
  if (req.credential) {
    req.credential.level = access.level;
    req.credential.boardId = access.board.id;
  }
}
