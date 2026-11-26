/**
 * Rank strategy per docs/02 §3: integer `position` with gaps of 1024.
 * - Insert at the tail: positionBetween(lastPosition, null)
 * - Insert at the head: positionBetween(null, firstPosition)
 * - Insert between two neighbors: positionBetween(before, after) → midpoint
 * - When the gap is exhausted (no integer strictly between, head hits ≤ 0,
 *   or int overflow), the COLUMN must be renumbered — `positionBetween`
 *   returns null and `renumberPositions(count)` produces the fresh list.
 */
export const RANK_STEP = 1024;

/** Largest position we allow (Prisma Int is a Postgres int4). */
const MAX_POSITION = 2147483647;

export function positionBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return RANK_STEP;
  if (before === null) {
    const pos = (after as number) - RANK_STEP;
    return pos > 0 ? pos : null;
  }
  if (after === null) {
    const pos = before + RANK_STEP;
    return pos <= MAX_POSITION ? pos : null;
  }
  if (after - before < 2) return null;
  const pos = Math.floor((before + after) / 2);
  return pos > before && pos < after ? pos : null;
}

/** True when inserting between these neighbors requires a column renumber. */
export function needsRenumber(before: number | null, after: number | null): boolean {
  return positionBetween(before, after) === null;
}

/** Fresh 1024-spaced position list for a column (renumber-on-exhaustion). */
export function renumberPositions(count: number): number[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => (i + 1) * RANK_STEP);
}
