import type { Board, PrismaClient } from '@prisma/client';
import type { Actor } from '../plugins/auth.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';
import { bus } from '../realtime/bus.js';
import { scheduleArchive } from './boards.js';
import { runDigestPass, type DigestLogger, type DigestPassResult } from './digest/index.js';

export const PURGE_GRACE_MS = 30 * 86400_000;

export async function archiveBoard(
  prisma: PrismaClient,
  board: Board,
  now: Date = new Date(),
  actor?: Actor,
): Promise<Board> {
  if (board.archived_at) return board;
  const archived = await prisma.board.update({ where: { id: board.id }, data: { archived_at: now } });
  await bus.publish(
    board.id,
    'board.archived',
    { id: board.id, archived_at: now.toISOString() },
    true,
    actor,
  );
  return archived;
}

export async function restoreBoard(
  prisma: PrismaClient,
  board: Board,
  input: { archive_after_days?: number | null; archive_on?: string | null } = {},
  now: Date = new Date(),
  actor?: Actor,
): Promise<Board> {
  const hasChoice = input.archive_after_days !== undefined || input.archive_on !== undefined;
  const schedule = hasChoice
    ? scheduleArchive(now, input)
    : scheduleArchive(now, { archive_after_days: board.archive_after_days });
  const restored = await prisma.board.update({
    where: { id: board.id },
    data: {
      archived_at: null,
      archive_after_days: schedule.archive_after_days,
      archive_at: schedule.archive_at,
    },
  });
  await bus.publish(
    board.id,
    'board.restored',
    {
      id: board.id,
      archive_at: schedule.archive_at ? schedule.archive_at.toISOString() : null,
    },
    true,
    actor,
  );
  return restored;
}

/** Hard purge in one transaction (docs/01 §2). No soft flags survive. */
export async function purgeBoard(prisma: PrismaClient, boardId: string, actor?: Actor): Promise<void> {
  const exists = await prisma.board.findUnique({ where: { id: boardId }, select: { id: true } });
  if (!exists) return;
  await bus.publish(boardId, 'board.purged', { id: boardId }, false, actor);
  await prisma.$transaction(async (tx) => {
    await tx.board.delete({ where: { id: boardId } });
  });
}

export interface SweepResult {
  archived: number;
  purged: number;
  digests: DigestPassResult;
}

export function runSweep(
  now: Date = new Date(),
  prisma: PrismaClient = defaultPrisma,
  log?: DigestLogger,
): Promise<SweepResult> {
  if (sweepInFlight) return sweepInFlight;
  sweepInFlight = sweep(now, prisma, log).finally(() => {
    sweepInFlight = null;
  });
  return sweepInFlight;
}

let sweepInFlight: Promise<SweepResult> | null = null;

/** Idempotent hourly sweep: archive due boards, purge past archived_at + 30d, then digests. */
async function sweep(now: Date, prisma: PrismaClient, log?: DigestLogger): Promise<SweepResult> {
  const due = await prisma.board.findMany({
    where: { archived_at: null, archive_at: { not: null, lte: now } },
  });
  for (const board of due) await archiveBoard(prisma, board, now);

  const purgeBefore = new Date(now.getTime() - PURGE_GRACE_MS);
  const expired = await prisma.board.findMany({
    where: { archived_at: { not: null, lte: purgeBefore } },
  });
  for (const board of expired) await purgeBoard(prisma, board.id);

  const digests = await runDigestPass(now, prisma, log);

  return { archived: due.length, purged: expired.length, digests };
}
