import { describe, expect, it } from 'vitest';
import { parseSseFrames } from '../src/api/client';
import type { BoardState } from '../src/api/types';
import {
  applyBoardEvent,
  applyCardDrop,
  dropColumnFor,
  planCardMove,
  planColumnMove,
} from '../src/hooks/live-board';

const baseState: BoardState = {
  id: 'b1',
  name: 'Launch',
  level: 'rw',
  archived: false,
  archive_after_days: 10,
  archive_at: '2026-11-01T00:00:00.000Z',
  archived_at: null,
  columns: [
    { id: 'c1', name: 'To Do', position: 1024 },
    { id: 'c2', name: 'Done', position: 2048 },
  ],
  cards: [
    {
      id: 'card1',
      column_id: 'c1',
      title: 'Set up repo',
      description: null,
      assignee: 'alice',
      tags: ['ops'],
      due_at: null,
      done: false,
      position: 1024,
      created_at: '2026-10-19T00:00:00.000Z',
      updated_at: '2026-10-19T00:00:00.000Z',
    },
    {
      id: 'card2',
      column_id: 'c2',
      title: 'Ship it',
      description: null,
      assignee: null,
      tags: [],
      due_at: null,
      done: false,
      position: 1024,
      created_at: '2026-10-19T00:00:00.000Z',
      updated_at: '2026-10-19T00:00:00.000Z',
    },
  ],
  member_names: [
    { name: 'alice', position: 1 },
    { name: 'bob', position: 2 },
  ],
  tag_colors: [{ name: 'ops', color: '#6798ff' }],
};

describe('SSE fixture frames', () => {
  it('applies card payloads carrying tags and due dates', () => {
    const raw =
      'event: card.updated\ndata: {"card":{"id":"card3","column_id":"c1","title":"New card","description":null,"assignee":null,"tags":["ops","infra"],"due_at":"2026-12-01T00:00:00.000Z","position":2048,"created_at":"2026-10-19T00:00:00.000Z","updated_at":"2026-10-19T00:00:00.000Z"}}\n\n' +
      'event: board.updated\ndata: {"tag_colors":[{"name":"ops","color":"#6798ff"},{"name":"infra","color":"#e879b9"}]}\n\n';

    const parsed = parseSseFrames(raw);
    expect(parsed.frames).toHaveLength(2);
    expect(parsed.rest).toBe('');

    let state = baseState;
    for (const frame of parsed.frames) {
      state = applyBoardEvent(state, { type: frame.event, payload: JSON.parse(frame.data) });
    }

    expect(state.cards.find((card) => card.id === 'card3')?.tags).toEqual(['ops', 'infra']);
    expect(state.tag_colors.map((tag) => tag.name)).toEqual(['ops', 'infra']);
  });

  it('handles card.deleted and column.deleted without touching other cards', () => {
    let state = applyBoardEvent(baseState, { type: 'card.deleted', payload: { id: 'card1' } });
    expect(state.cards.map((card) => card.id)).toEqual(['card2']);
    state = applyBoardEvent(state, { type: 'column.deleted', payload: { id: 'c2' } });
    expect(state.columns.map((column) => column.id)).toEqual(['c1']);
    expect(state.cards).toEqual([]);
  });
});

describe('dropColumnFor', () => {
  it('resolves a dropped card to its column', () => {
    expect(dropColumnFor(baseState, 'card2')?.name).toBe('Done');
  });

  it('resolves a dropped column id to itself', () => {
    expect(dropColumnFor(baseState, 'c1')?.name).toBe('To Do');
  });

  it('returns undefined for unknown targets', () => {
    expect(dropColumnFor(baseState, 'nope')).toBeUndefined();
  });
});

/** A column with three cards, so a middle gap actually exists. */
const dropState: BoardState = {
  ...baseState,
  cards: [
    { ...baseState.cards[0], id: 'a', column_id: 'c1', position: 1024 },
    { ...baseState.cards[0], id: 'b', column_id: 'c1', position: 2048 },
    { ...baseState.cards[0], id: 'c', column_id: 'c1', position: 3072 },
    { ...baseState.cards[0], id: 'x', column_id: 'c2', position: 1024 },
  ],
};

describe('drop plan', () => {
  /**
   * Gap ids name their neighbours (`slot:<col>:gap:<before|_>:<after|_>`) so a
   * gap means the same thing with or without an active filter. `above:` /
   * `below:` are synthesized by the collision resolver from a card hit.
   * (rendered: a, b, c)
   */
  it('appends when the column itself is the target', () => {
    const plan = planCardMove(dropState, 'a', 'c1');
    expect(plan?.sameColumn).toBe(true);
    expect(plan?.append).toBe(true);
    // The tail card is named so the server ranks the move at the END.
    expect(plan?.before).toBe('c');
    expect(plan?.after).toBeNull();
  });

  it('moves the LAST card to the TOP when the head gap is the target', () => {
    const plan = planCardMove(dropState, 'c', 'slot:c1:gap:_:a');
    expect(plan?.append).toBe(false);
    expect(plan?.index).toBe(0);
    expect(plan?.before).toBeNull();
    expect(plan?.after).toBe('a');
  });

  it('moves the FIRST card below b, landing it second (downward)', () => {
    // The gap is between b and c, so `a` lands second.
    const plan = planCardMove(dropState, 'a', 'slot:c1:gap:b:c');
    expect(plan?.before).toBe('b');
    expect(plan?.after).toBe('c');
    expect(plan?.index).toBe(1);
  });

  it('moves the LAST card into the a–b gap, landing it second (upward)', () => {
    const plan = planCardMove(dropState, 'c', 'slot:c1:gap:a:b');
    expect(plan?.before).toBe('a');
    expect(plan?.after).toBe('b');
    expect(plan?.index).toBe(1);
  });

  it('resolves the gap between two VISIBLE cards even when a filter hides one between them', () => {
    // b is filtered out; the rendered gap sits between a and c.
    const plan = planCardMove(dropState, 'c', 'slot:c1:gap:a:_');
    expect(plan?.before).toBe('a');
    expect(plan?.after).toBeNull();
    expect(plan?.append).toBe(true);
  });

  it('never names the dragged card as its own neighbour', () => {
    // Dropping `c` at its own tail gap is a no-op, not a move to the head.
    const plan = planCardMove(dropState, 'c', 'slot:c1:gap:c:_');
    expect(plan?.before).toBe('b');
    expect(plan?.after).toBeNull();
    expect(plan?.append).toBe(true);
  });

  it('carries the neighbours across columns', () => {
    const plan = planCardMove(dropState, 'a', 'slot:c2:gap:x:_');
    expect(plan?.sameColumn).toBe(false);
    expect(plan?.target.id).toBe('c2');
    expect(plan?.before).toBe('x');
    expect(plan?.after).toBeNull();
  });

  it('treats a drop on a card as above/below that card', () => {
    const plan = planCardMove(dropState, 'c', 'a');
    expect(plan?.target.id).toBe('c1');
    expect(plan?.index).toBe(0);
    expect(plan?.after).toBe('a');
  });

  it('resolves a pointer-in-upper-half slot synthesized by the collision resolver', () => {
    const plan = planCardMove(dropState, 'c', 'slot:c1:above:b');
    expect(plan?.before).toBe('a');
    expect(plan?.after).toBe('b');
  });

  it('resolves a pointer-in-lower-half slot synthesized by the collision resolver', () => {
    const plan = planCardMove(dropState, 'c', 'slot:c1:below:a');
    expect(plan?.before).toBe('a');
    expect(plan?.after).toBe('b');
    expect(plan?.index).toBe(1);
  });

  it('appends when a neighbour id went stale mid-drag', () => {
    // The neighbour was deleted or left the column while the drag ran.
    const plan = planCardMove(dropState, 'x', 'slot:c2:gap:gone:_');
    expect(plan?.append).toBe(true);
  });
});

describe('applyCardDrop', () => {
  it('moves the first card down to second place', () => {
    const plan = planCardMove(dropState, 'a', 'slot:c1:gap:b:c');
    const cards = applyCardDrop(dropState.cards, plan!);
    const c1 = cards.filter((card) => card.column_id === 'c1').sort((a, b) => a.position - b.position);
    expect(c1.map((card) => card.id)).toEqual(['b', 'a', 'c']);
    expect(c1.map((card) => card.position)).toEqual([1024, 2048, 3072]);
  });

  it('moves the last card up to first place', () => {
    const plan = planCardMove(dropState, 'c', 'slot:c1:gap:_:a');
    const cards = applyCardDrop(dropState.cards, plan!);
    const c1 = cards.filter((card) => card.column_id === 'c1').sort((a, b) => a.position - b.position);
    expect(c1.map((card) => card.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('column reorder plan', () => {
  it('sends the 0-based target index when moving a column forward', () => {
    const plan = planColumnMove(baseState.columns, 'c1', 'c2');
    expect(plan?.index).toBe(1);
    expect(plan?.columns.map((column) => column.name)).toEqual(['Done', 'To Do']);
    expect(plan?.columns.map((column) => column.position)).toEqual([1024, 2048]);
  });

  it('sends the 0-based target index when moving a column backward', () => {
    const plan = planColumnMove(baseState.columns, 'c2', 'c1');
    expect(plan?.index).toBe(0);
    expect(plan?.columns.map((column) => column.name)).toEqual(['Done', 'To Do']);
  });

  it('leaves a same-column drop unchanged', () => {
    expect(planColumnMove(baseState.columns, 'c1', 'c1')).toBeNull();
  });
});

describe('board.updated access metadata', () => {
  it('applies member and share-mode changes carried in board.updated', () => {
    const next = applyBoardEvent(baseState, {
      type: 'board.updated',
      payload: {
        member_names: [{ name: 'carol', position: 0 }],
        mode: 'ro',
      },
    });
    expect(next.member_names).toEqual([{ name: 'carol', position: 0 }]);
    expect(next.share_mode).toBe('ro');
  });

  it('keeps the previous mode when the payload has no valid mode', () => {
    const next = applyBoardEvent(
      { ...baseState, share_mode: 'rw' },
      { type: 'board.updated', payload: { connection_changed: true } },
    );
    expect(next.share_mode).toBe('rw');
  });
});

describe('comment events', () => {
  const first = {
    id: 'cm1',
    body: 'First take',
    author_type: 'human' as const,
    author_label: 'alice',
    created_at: '2026-10-01T00:00:00.000Z',
  };
  const second = {
    id: 'cm2',
    body: 'Live note',
    author_type: 'agent' as const,
    author_label: 'bot',
    created_at: '2026-10-02T00:00:00.000Z',
  };

  it('appends comment.created once per card and ignores a duplicate id', () => {
    let state = applyBoardEvent(baseState, {
      type: 'comment.created',
      payload: { card_id: 'card1', comment: first },
    });
    state = applyBoardEvent(state, {
      type: 'comment.created',
      payload: { card_id: 'card1', comment: second },
    });
    state = applyBoardEvent(state, {
      type: 'comment.created',
      payload: { card_id: 'card1', comment: first },
    });
    expect(state.comments?.card1.map((item) => item.id)).toEqual(['cm1', 'cm2']);
    expect(state.comments?.card2).toBeUndefined();
  });

  it('removes comment.deleted from the matching card only', () => {
    const seeded: BoardState = {
      ...baseState,
      comments: { card1: [first, second], card2: [first] },
    };
    const state = applyBoardEvent(seeded, {
      type: 'comment.deleted',
      payload: { card_id: 'card1', comment_id: 'cm1' },
    });
    expect(state.comments?.card1.map((item) => item.id)).toEqual(['cm2']);
    expect(state.comments?.card2.map((item) => item.id)).toEqual(['cm1']);
  });
});
