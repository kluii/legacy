import type { Board, Connection, PrismaClient, User } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import { hashSecret } from './secrets.js';

export const CONNECTION_CAP = 500;

/** docs/01 §4.7: a logged-in user opening a board link is connected at the current link mode. */
export async function connectLoggedUser(
  prisma: PrismaClient,
  userId: string,
  board: Board,
): Promise<Connection | null> {
  if (board.owner_id === userId) return null;

  const existing = await prisma.connection.findUnique({
    where: { user_id_board_id: { user_id: userId, board_id: board.id } },
  });
  if (existing) return existing;

  const count = await prisma.connection.count({ where: { board_id: board.id } });
  if (count >= CONNECTION_CAP) {
    throw httpError(
      409,
      'cap_reached',
      `this board already has ${CONNECTION_CAP} connections; revoke one before adding another`,
    );
  }

  return prisma.connection.create({
    data: { user_id: userId, board_id: board.id, level: board.share_mode },
  });
}

export async function findShareBoard(prisma: PrismaClient, token: string): Promise<Board | null> {
  return prisma.board.findUnique({ where: { share_token_hash: hashSecret(token) } });
}

export async function listConnections(
  prisma: PrismaClient,
  boardId: string,
): Promise<(Connection & { user: User })[]> {
  return prisma.connection.findMany({
    where: { board_id: boardId },
    include: { user: true },
    orderBy: { created_at: 'asc' },
  });
}

export async function changeConnectionLevel(
  prisma: PrismaClient,
  boardId: string,
  userId: string,
  level: 'ro' | 'rw',
): Promise<Connection & { user: User }> {
  const existing = await prisma.connection.findUnique({
    where: { user_id_board_id: { user_id: userId, board_id: boardId } },
    include: { user: true },
  });
  if (!existing) {
    throw httpError(
      404,
      'not_found',
      'this account is not connected to the board; check GET /boards/:id/connections',
    );
  }
  return prisma.connection.update({
    where: { user_id_board_id: { user_id: userId, board_id: boardId } },
    data: { level },
    include: { user: true },
  });
}

export async function revokeConnection(prisma: PrismaClient, boardId: string, userId: string): Promise<void> {
  const existing = await prisma.connection.findUnique({
    where: { user_id_board_id: { user_id: userId, board_id: boardId } },
  });
  if (!existing) {
    throw httpError(
      404,
      'not_found',
      'this account is not connected to the board; check GET /boards/:id/connections',
    );
  }
  await prisma.connection.delete({ where: { user_id_board_id: { user_id: userId, board_id: boardId } } });
}
