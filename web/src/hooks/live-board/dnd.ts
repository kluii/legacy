/**
 * Drag & drop planning: translate a dnd-kit `over` target into the exact drop
 * slot and the NEIGHBOUR card ids the server needs to rank the move
 * (neighbour-based ranks, never client-computed indexes).
 */
import type { BoardState, Card, Column } from '../../api/types';

export interface CardDropPlan {
  card: Card;
  target: Column;
  /** Card ids the moved card will sit between — what the server needs to rank it. */
  before: string | null;
  after: string | null;
  /** Index the card lands at, for the optimistic reorder. */
  index: number;
  sameColumn: boolean;
  /** True when the drop is the end of the column (round-1 append semantics). */
  append: boolean;
}

/**
 * Resolve a drag `over` target into a concrete drop slot (round-3).
 *
 * The old plan always computed `max(position) + 1024`, so every drop — between
 * two cards included — landed at the bottom of the column: the API had no way to
 * express an arbitrary slot and the client never asked for one. The plan now
 * carries the NEIGHBOURS at the drop point (`before`/`after` card ids), which
 * the server turns into a rank. `over` can be a column (append to its end) or a
 * card (insert immediately above that card).
 */
export function planCardMove(
  state: BoardState,
  cardId: string,
  overId: string | null | undefined,
): CardDropPlan | null {
  const card = state.cards.find((item) => item.id === cardId);
  const target = dropColumnFor(state, overId);
  if (!card || !target) return null;

  const rendered = state.cards
    .filter((item) => item.column_id === target.id)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const withoutDragged = rendered.filter((item) => item.id !== card.id);

  // Slot ids name the gap by the cards that visually surround it, never by an
  // index (ux rework round-1). An index counts the FILTERED list the user sees,
  // so under an active filter it pointed at the wrong cards. Formats:
  //   slot:<col>:gap:<beforeId|_>:<afterId|_>   — a real rendered gap
  //   slot:<col>:above:<cardId>                 — pointer in a card's upper half
  //   slot:<col>:below:<cardId>                 — pointer in its lower half
  let beforeId: string | null;
  let afterId: string | null;
  if (overId?.startsWith('slot:')) {
    const [, , kind, a, b] = overId.split(':');
    if (kind === 'gap') {
      beforeId = a && a !== '_' ? a : null;
      afterId = b && b !== '_' ? b : null;
    } else if (kind === 'above' && a) {
      const at = withoutDragged.findIndex((item) => item.id === a);
      beforeId = at > 0 ? withoutDragged[at - 1].id : null;
      afterId = a;
    } else if (kind === 'below' && a) {
      const at = withoutDragged.findIndex((item) => item.id === a);
      beforeId = a;
      afterId = at >= 0 ? (withoutDragged[at + 1]?.id ?? null) : null;
    } else {
      return null;
    }
  } else if (overId === target.id) {
    // The column itself: append to the end (round-1 default semantics). Send
    // the last card as `before`: `null/null` would rank the card at the HEAD
    // of an empty-looking insert, not the tail.
    beforeId = withoutDragged.at(-1)?.id ?? null;
    afterId = null;
  } else if (overId) {
    // A bare card id (keyboard path): drop directly above that card.
    const at = withoutDragged.findIndex((item) => item.id === overId);
    if (at < 0) {
      beforeId = null;
      afterId = null;
    } else {
      beforeId = at > 0 ? withoutDragged[at - 1].id : null;
      afterId = overId;
    }
  } else {
    return null;
  }

  // A rendered gap can name the dragged card when the pointer hovers the slot
  // the card was just lifted from. The dragged card is transparent: read the
  // NEXT stored neighbour instead, so the move is a no-op at that slot.
  if (beforeId === card.id) {
    const at = rendered.findIndex((item) => item.id === card.id);
    beforeId = at > 0 ? (withoutDragged[at - 1]?.id ?? null) : null;
  }
  if (afterId === card.id) {
    const at = rendered.findIndex((item) => item.id === card.id);
    afterId = withoutDragged[at]?.id ?? null;
  }
  // Neighbour that left the column or was deleted mid-drag (filter change):
  // fall back to the column edge it belonged to.
  const stillInColumn = new Set(withoutDragged.map((item) => item.id));
  if (beforeId !== null && !stillInColumn.has(beforeId)) beforeId = null;
  if (afterId !== null && !stillInColumn.has(afterId)) afterId = null;

  const index = afterId ? withoutDragged.findIndex((item) => item.id === afterId) : withoutDragged.length;

  return {
    card,
    target,
    before: beforeId,
    after: afterId,
    index: index < 0 ? withoutDragged.length : index,
    sameColumn: card.column_id === target.id,
    append: afterId === null,
  };
}

/**
 * Re-space ONE column by its stored order (1024 apart). Called after the server
 * answers a move so the rendered order is derived from the ranks PostgreSQL now
 * holds, instead of from the optimistic guess that preceded them.
 */
export function respaceColumn(cards: Card[], columnId: string): Card[] {
  const inColumn = cards
    .filter((item) => item.column_id === columnId)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const respaced = new Map(inColumn.map((item, index) => [item.id, (index + 1) * 1024]));
  return cards.map((item) => (respaced.has(item.id) ? { ...item, position: respaced.get(item.id)! } : item));
}

/** The optimistic card list after a drop: the moved card sits at `index`. */
export function applyCardDrop(cards: Card[], plan: CardDropPlan): Card[] {
  const others = cards.filter((item) => item.id !== plan.card.id);
  const inTarget = others
    .filter((item) => item.column_id === plan.target.id)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const rest = others.filter((item) => item.column_id !== plan.target.id);

  // Re-space the target column locally so a card that only carries its old rank
  // still renders in the right place until the server's answer arrives.
  const sequence = [...inTarget];
  sequence.splice(plan.index, 0, { ...plan.card, column_id: plan.target.id });
  const respaced = sequence.map((item, position) => ({ ...item, position: (position + 1) * 1024 }));
  return [...rest, ...respaced];
}

/** Resolve a dnd-kit `over` id (column or card) to the target column. */
export function dropColumnFor(state: BoardState, overId: string | null | undefined): Column | undefined {
  if (!overId) return undefined;
  if (overId.startsWith('slot:')) {
    const columnId = overId.split(':')[1];
    return state.columns.find((column) => column.id === columnId);
  }
  const direct = state.columns.find((column) => column.id === overId);
  if (direct) return direct;
  // Card droppables are namespaced `card:<id>` so they can coexist with the
  // draggable that carries the same id.
  const cardId = overId.startsWith('card:') ? overId.slice(5) : overId;
  const card = state.cards.find((item) => item.id === cardId);
  if (!card) return undefined;
  return state.columns.find((column) => column.id === card.column_id);
}

/**
 * Optimistic column order plus the 0-based target index the server expects.
 * The backend clamps `position` as a list index, not a rank value.
 */
export function planColumnMove(
  columns: Column[],
  movedId: string,
  targetId: string,
): { columns: Column[]; index: number } | null {
  const ordered = [...columns].sort((a, b) => a.position - b.position);
  const from = ordered.findIndex((column) => column.id === movedId);
  const to = ordered.findIndex((column) => column.id === targetId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...ordered];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return {
    columns: next.map((column, index) => ({ ...column, position: (index + 1) * 1024 })),
    index: to,
  };
}
