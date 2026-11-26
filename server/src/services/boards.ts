import { randomUUID } from 'node:crypto';
import type { Board, Column, MemberName, PrismaClient } from '@prisma/client';
import type { Level } from '../contracts/common.js';
import { httpError } from '../lib/errors.js';
import type { Credential } from '../plugins/auth.js';
import { shareUrl } from '../lib/share-url.js';
import { deriveShareToken, hashSecret } from './secrets.js';
import { defaultTagColor } from './tags.js';

export const CAPS = { cards: 5000, columns: 30, members: 200, connections: 500 } as const;
export type BoardTemplate = 'blank' | 'classic' | 'review';

const COLUMN_SEEDS: Record<BoardTemplate, string[]> = {
  blank: [],
  classic: ['To Do', 'In Progress', 'Done'],
  review: ['To Do', 'In Progress', 'Review', 'Done'],
};
const RANK_STEP = 1024;

export interface ArchiveSchedule {
  archive_after_days: number | null;
  archive_at: Date | null;
}

export function scheduleArchive(
  now: Date,
  input: { archive_after_days?: number | null; archive_on?: string | null },
): ArchiveSchedule {
  if (input.archive_on) {
    const [y, m, d] = input.archive_on.split('-').map((n) => Number.parseInt(n, 10));
    return { archive_after_days: null, archive_at: new Date(Date.UTC(y, m - 1, d, 23, 59, 59)) };
  }
  if (input.archive_after_days == null) {
    return { archive_after_days: null, archive_at: null };
  }
  return {
    archive_after_days: input.archive_after_days,
    archive_at: new Date(now.getTime() + input.archive_after_days * 86400_000),
  };
}

export interface CreateBoardInput {
  name: string;
  members: string[];
  archive_after_days?: number | null;
  archive_on?: string | null;
  template?: BoardTemplate;
}

export async function createBoard(
  prisma: PrismaClient,
  ownerId: string,
  input: CreateBoardInput,
): Promise<Board & { columns: Column[]; memberNames: MemberName[] }> {
  const id = randomUUID();
  const schedule = scheduleArchive(new Date(), input);
  const template = input.template ?? 'classic';
  const seeds = COLUMN_SEEDS[template];
  const members = [...new Set(input.members)];
  if (members.length > 200) {
    throw httpError(
      409,
      'cap_reached',
      'a board can hold at most 200 member names; keep the assignee list disposable',
    );
  }

  return prisma.board.create({
    data: {
      id,
      name: input.name,
      owner_id: ownerId,
      archive_after_days: schedule.archive_after_days,
      archive_at: schedule.archive_at,
      share_token_hash: hashSecret(deriveShareToken(id, 1)),
      share_version: 1,
      ...(template === 'review' ? { tag_colors: { review: defaultTagColor('review') } } : {}),
      columns: {
        create: seeds.map((name, i) => ({ name, position: (i + 1) * RANK_STEP })),
      },
      memberNames: {
        create: members.map((name, i) => ({ name, position: i })),
      },
    },
    include: { columns: { orderBy: { position: 'asc' } }, memberNames: { orderBy: { position: 'asc' } } },
  });
}

export interface BoardSummary {
  id: string;
  name: string;
  role: Level;
  archived: boolean;
  /** Absolute /b/<token> link — OWNED boards only (round-3: the dashboard needs it to render Open/Copy). */
  share_url?: string;
  /** Absolute UTC auto-archive instant, null = Never (round-3: countdown chips). */
  archive_at?: string | null;
  /** Size of the board's member-name list (round-3). */
  member_count?: number;
}

async function memberCounts(prisma: PrismaClient, boardIds: string[]): Promise<Map<string, number>> {
  if (boardIds.length === 0) return new Map();
  const rows = await prisma.memberName.groupBy({
    by: ['board_id'],
    where: { board_id: { in: boardIds } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.board_id, r._count._all]));
}

function summaryView(board: Board, role: Level, owner: boolean, memberCount: number): BoardSummary {
  return {
    id: board.id,
    name: board.name,
    role,
    archived: board.archived_at !== null,
    archive_at: board.archive_at ? board.archive_at.toISOString() : null,
    member_count: memberCount,
    ...(owner ? { share_url: shareUrl(board.id, board.share_version) } : {}),
  };
}

/** Owned boards + connected boards only; a share token or board key sees exactly its board. */
export async function listBoardsFor(prisma: PrismaClient, credential: Credential): Promise<BoardSummary[]> {
  if (credential.kind === 'boardKey') {
    const board = await prisma.board.findUnique({ where: { id: credential.boardId } });
    if (!board) return [];
    const countBy = await memberCounts(prisma, [board.id]);
    return [summaryView(board, credential.level, false, countBy.get(board.id) ?? 0)];
  }

  if (credential.kind === 'share') {
    const board = await prisma.board.findUnique({ where: { id: credential.boardId } });
    if (!board) return [];
    const countBy = await memberCounts(prisma, [board.id]);
    return [summaryView(board, board.share_mode, false, countBy.get(board.id) ?? 0)];
  }

  const userId = credential.user?.id;
  if (!userId) return [];

  const [owned, connections] = await Promise.all([
    prisma.board.findMany({ where: { owner_id: userId }, orderBy: { created_at: 'asc' } }),
    prisma.connection.findMany({
      where: { user_id: userId },
      include: { board: true },
      orderBy: { created_at: 'asc' },
    }),
  ]);

  const counts = await memberCounts(prisma, [
    ...owned.map((b) => b.id),
    ...connections.map((c) => c.board.id),
  ]);

  const rows = new Map<string, BoardSummary>();
  for (const board of owned) {
    rows.set(board.id, summaryView(board, 'creator', true, counts.get(board.id) ?? 0));
  }
  for (const connection of connections) {
    if (!rows.has(connection.board_id)) {
      rows.set(
        connection.board_id,
        summaryView(connection.board, connection.level, false, counts.get(connection.board_id) ?? 0),
      );
    }
  }
  return [...rows.values()];
}

/** PUT /boards/:id/meta — rename and/or reschedule; undefined keeps the current value. */
export async function updateBoardMeta(
  prisma: PrismaClient,
  board: Board,
  input: { name?: string; archive_after_days?: number | null; archive_on?: string | null },
): Promise<Board> {
  const data: {
    name?: string;
    archive_after_days?: number | null;
    archive_at?: Date | null;
  } = {};
  if (input.name !== undefined) data.name = input.name;

  if (input.archive_on !== undefined && input.archive_on !== null) {
    const schedule = scheduleArchive(new Date(), { archive_on: input.archive_on });
    data.archive_after_days = schedule.archive_after_days;
    data.archive_at = schedule.archive_at;
  } else if (input.archive_after_days !== undefined) {
    const schedule = scheduleArchive(new Date(), { archive_after_days: input.archive_after_days });
    data.archive_after_days = schedule.archive_after_days;
    data.archive_at = schedule.archive_at;
  }

  return prisma.board.update({ where: { id: board.id }, data });
}
