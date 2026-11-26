import { describe, expect, it } from 'vitest';
import { RANK_STEP, needsRenumber, positionBetween, renumberPositions } from '../src/lib/rank.js';

describe('positionBetween', () => {
  it('seeds an empty list with RANK_STEP', () => {
    expect(positionBetween(null, null)).toBe(RANK_STEP);
  });

  it('appends at the tail with a 1024 gap', () => {
    expect(positionBetween(1024, null)).toBe(2048);
    expect(positionBetween(2048, null)).toBe(3072);
  });

  it('prepends at the head with a 1024 gap when there is room', () => {
    expect(positionBetween(null, 3072)).toBe(2048);
  });

  it('returns null at the head when no room remains (→ renumber)', () => {
    expect(positionBetween(null, 1024)).toBeNull();
    expect(positionBetween(null, 1)).toBeNull();
  });

  it('returns the exact midpoint between neighbors', () => {
    expect(positionBetween(1024, 2048)).toBe(1536);
    expect(positionBetween(1024, 3072)).toBe(2048);
    expect(positionBetween(1, 3)).toBe(2);
  });

  it('returns null when the gap is exhausted (→ renumber)', () => {
    expect(positionBetween(1024, 1025)).toBeNull(); // gap 1 — no integer between
    expect(positionBetween(1024, 1026)).toBe(1025);
  });

  it('returns null at int4 tail overflow (→ renumber)', () => {
    expect(positionBetween(2147483646, null)).toBeNull(); // 2147483646+1024 > int4 max
  });
});

describe('needsRenumber', () => {
  it('mirrors the null cases of positionBetween', () => {
    expect(needsRenumber(null, 1024)).toBe(true);
    expect(needsRenumber(1024, 1025)).toBe(true);
    expect(needsRenumber(1024, 2048)).toBe(false);
    expect(needsRenumber(1024, null)).toBe(false);
  });
});

describe('renumberPositions', () => {
  it('produces fresh 1024-spaced positions', () => {
    expect(renumberPositions(3)).toEqual([1024, 2048, 3072]);
  });

  it('handles zero and negatives gracefully', () => {
    expect(renumberPositions(0)).toEqual([]);
    expect(renumberPositions(-2)).toEqual([]);
  });
});

describe('RANK_STEP', () => {
  it('is 1024 per docs/02 §3', () => {
    expect(RANK_STEP).toBe(1024);
  });
});
