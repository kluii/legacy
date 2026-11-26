/**
 * Card position plumbing: integer ranks with gaps of 1024 (lib/rank.ts has the
 * pure math). Every insert resolves its rank from NEIGHBOUR cards the client
 * saw, never from a client-computed index; a column renumber happens only when
 * a gap is exhausted.
 */
import type { Card, PrismaClient } from '@prisma/client';
import { httpError } from '../../lib/errors.js';
import { positionBetween, renumberPositions } from '../../lib/rank.js';

export const RANK_STEP = 1024;

export function ordered(cards: Pick<Card, 'id' | 'position'>[]): Pick<Card, 'id' | 'position'>[] {
  return [...cards].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

export async function insertPosition(
  prisma: PrismaClient,
  columnId: string,
  index: number | undefined,
  excludeId?: string,
): Promise<number> {
  const cards = ordered(
    await prisma.card.findMany({ where: { column_id: columnId }, select: { id: true, position: true } }),
  );
  const list = cards.filter((c) => c.id !== excludeId);
  const at = Math.max(0, Math.min(index ?? list.length, list.length));
  const before = list[at - 1]?.position ?? null;
  const after = list[at]?.position ?? null;
  const position = positionBetween(before, after);
  if (position !== null) return position;

  return prisma.$transaction(async (tx) => {
    const fresh = renumberPositions(list.length + 1).map((p) => p + RANK_STEP);
    let cursor = 0;
    for (const card of list) {
      await tx.card.update({ where: { id: card.id }, data: { position: fresh[cursor++] } });
    }
    const beforeFresh = at > 0 ? fresh[at - 1] : null;
    const afterFresh = at < list.length ? fresh[at] : null;
    const computed = positionBetween(beforeFresh, afterFresh);
    if (computed === null) throw httpError(500, 'internal_error', 'could not compute a card position; retry');
    return computed;
  });
}

/**
 * Renumber a column and return a rank at the tail (used when the tail rank
 * overflowed, which only happens after ~2 million appends).
 */
export async function appendAfterRenumber(
  prisma: PrismaClient,
  columnId: string,
  excludeId?: string,
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const cards = ordered(
      (
        await tx.card.findMany({ where: { column_id: columnId }, select: { id: true, position: true } })
      ).filter((row) => row.id !== excludeId),
    );
    const fresh = renumberPositions(cards.length + 1).map((p) => p + RANK_STEP);
    let cursor = 0;
    for (const row of cards) {
      await tx.card.update({ where: { id: row.id }, data: { position: fresh[cursor++] } });
    }
    return fresh[cards.length];
  });
}

/**
 * Rank between two EXPLICIT neighbours (round-3 arbitrary drop).
 *
 * The client sends the card ids it saw above and below the drop point, so the
 * new rank never depends on an index that may have shifted. Neighbours are
 * resolved to their stored positions server-side; a neighbour that moved away
 * or was deleted falls back to the column edge it belonged to, and an exhausted
 * gap triggers the same renumber as a plain append.
 */
export async function insertBetween(
  prisma: PrismaClient,
  columnId: string,
  beforeId: string | null,
  afterId: string | null,
  excludeId?: string,
): Promise<number> {
  const neighbours = await prisma.card.findMany({
    where: { column_id: columnId, id: { in: [beforeId, afterId].filter((id): id is string => id !== null) } },
    select: { id: true, position: true },
  });
  const beforeRow = beforeId ? neighbours.find((row) => row.id === beforeId) : undefined;
  const afterRow = afterId ? neighbours.find((row) => row.id === afterId) : undefined;

  // The client named neighbours but NONE of them still exists (deleted, or
  // moved away mid-drag). Anchoring to "null/null" would silently drop the card
  // at the HEAD of the column, which is never what a drop meant: append instead,
  // the same place the round-1 call would have put it.
  const namedNeighbour = Boolean(beforeId || afterId);
  if (namedNeighbour && !beforeRow && !afterRow) {
    const last = await prisma.card.findFirst({
      where: { column_id: columnId, id: { not: excludeId ?? '' } },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    return (
      positionBetween(last?.position ?? null, null) ??
      (await appendAfterRenumber(prisma, columnId, excludeId))
    );
  }

  const direct = positionBetween(beforeRow?.position ?? null, afterRow?.position ?? null);
  if (direct !== null) return direct;

  // Gap exhausted (or a neighbour vanished): renumber this column once and
  // recompute against the fresh positions.
  return prisma.$transaction(async (tx) => {
    const cards = ordered(
      (
        await tx.card.findMany({ where: { column_id: columnId }, select: { id: true, position: true } })
      ).filter((row) => row.id !== excludeId),
    );
    const fresh = renumberPositions(cards.length + 1).map((p) => p + RANK_STEP);
    const freshById = new Map<string, number>();
    let cursor = 0;
    for (const row of cards) {
      const value = fresh[cursor++];
      freshById.set(row.id, value);
      await tx.card.update({ where: { id: row.id }, data: { position: value } });
    }
    // A neighbour that is the moved card itself, or one that vanished, resolves
    // to null = the column edge it belonged to; the insert then lands at the
    // head or the tail rather than failing.
    const beforeFresh = beforeId ? (freshById.get(beforeId) ?? null) : null;
    const afterFresh = afterId ? (freshById.get(afterId) ?? null) : null;
    const computed = positionBetween(beforeFresh, afterFresh);
    if (computed === null) throw httpError(500, 'internal_error', 'could not compute a card position; retry');
    return computed;
  });
}
