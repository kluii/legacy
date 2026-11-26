/** Query layer: collect the raw rows for one account, then hand them to the pure builder (build.ts). */
import type { Board, Card, Column, PrismaClient } from '@prisma/client';
import { buildDigest } from './build.js';
import type { Digest, DigestBoard } from './types.js';

function boardRows(
  boards: (Board & { columns: Column[] })[],
  connections: { board: Board & { columns: Column[] } }[],
): DigestBoard[] {
  const merged = new Map<string, DigestBoard>();
  for (const board of [...boards, ...connections.map((row) => row.board)]) {
    if (merged.has(board.id)) continue;
    merged.set(board.id, {
      id: board.id,
      name: board.name,
      columns: board.columns.map((column) => ({ id: column.id, name: column.name })),
    });
  }
  return [...merged.values()];
}

/** Collect the raw rows for one account, then hand them to the pure builder. */
export async function collectDigest(
  prisma: PrismaClient,
  user: { id: string; username: string },
  now: Date = new Date(),
  lastDigestAt: Date | null = null,
): Promise<Digest> {
  const [owned, connections] = await Promise.all([
    prisma.board.findMany({
      where: { owner_id: user.id },
      include: { columns: { orderBy: { position: 'asc' } } },
      orderBy: { created_at: 'asc' },
    }),
    prisma.connection.findMany({
      where: { user_id: user.id },
      include: { board: { include: { columns: { orderBy: { position: 'asc' } } } } },
      orderBy: { created_at: 'asc' },
    }),
  ]);
  const boards = boardRows(owned, connections);
  const boardIds = boards.map((board) => board.id);
  const windowStart = lastDigestAt ?? new Date(now.getTime() - 24 * 3600_000);

  const [events, cards] = boardIds.length
    ? await Promise.all([
        prisma.event.findMany({
          where: { board_id: { in: boardIds }, created_at: { gte: windowStart, lte: now } },
          orderBy: { id: 'asc' },
        }),
        prisma.card.findMany({ where: { board_id: { in: boardIds } } }),
      ])
    : [[], []];

  return buildDigest({
    user,
    boards,
    events: events.map((event) => ({
      id: event.id,
      board_id: event.board_id,
      type: event.type,
      payload: event.payload,
      created_at: event.created_at,
      actor_kind: event.actor_kind,
      actor_label: event.actor_label,
      actor_user_id: event.actor_user_id,
    })),
    cards: (cards as Card[]).map((card) => ({
      id: card.id,
      board_id: card.board_id,
      title: card.title,
      assignee: card.assignee,
      due_at: card.due_at,
      column_id: card.column_id,
      updated_at: card.updated_at,
    })),
    window_start: windowStart,
    now,
  });
}
