/**
 * Pure SSE → state reducer. Mutations merge by id, never blind-append: over a
 * slow link the SSE echo of a mutation can arrive BEFORE its own HTTP response,
 * and appending renders the entity twice (unit-testable against fixture frames).
 */
import type { BoardEvent } from '../../api/client';
import type { BoardState, Card, Column, Comment, TagColor } from '../../api/types';

export type Record = { [key: string]: unknown };

export function isRecord(value: unknown): value is Record {
  return typeof value === 'object' && value !== null;
}

function entity<T>(payload: unknown, key: string): T | null {
  if (!isRecord(payload)) return null;
  const nested = payload[key];
  if (isRecord(nested)) return nested as T;
  return payload as T;
}

function upsertCard(cards: Card[], next: Card): Card[] {
  return cards.some((card) => card.id === next.id)
    ? cards.map((card) => (card.id === next.id ? next : card))
    : [...cards, next];
}

function upsertColumn(columns: Column[], next: Column): Column[] {
  return columns.some((column) => column.id === next.id)
    ? columns.map((column) => (column.id === next.id ? next : column))
    : [...columns, next];
}

/**
 * Merge incoming entities into existing ones by id — order preserved, no
 * duplicates (pilot feedback: through a slow tunnel, mutation responses can
 * arrive AFTER their SSE echo; blind appends rendered entities twice).
 */
export function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const incomingById = new Map(incoming.map((item) => [item.id, item]));
  const merged = existing.map((item) => incomingById.get(item.id) ?? item);
  const appended = incoming.filter((item) => !existing.some((e) => e.id === item.id));
  return [...merged, ...appended];
}

/** Pure SSE reducer — unit-testable against fixture frames (plan T9). */
export function applyBoardEvent(state: BoardState, event: BoardEvent): BoardState {
  const payload = event.payload;

  switch (event.type) {
    case 'card.created':
    case 'card.updated':
    case 'card.moved': {
      const card = entity<Card>(payload, 'card');
      return card?.id ? { ...state, cards: upsertCard(state.cards, card) } : state;
    }
    case 'card.deleted': {
      if (!isRecord(payload)) return state;
      const id = String(payload.id ?? payload.card_id ?? '');
      return { ...state, cards: state.cards.filter((card) => card.id !== id) };
    }
    case 'column.created':
    case 'column.updated': {
      const column = entity<Column>(payload, 'column');
      return column?.id ? { ...state, columns: upsertColumn(state.columns, column) } : state;
    }
    case 'column.deleted': {
      if (!isRecord(payload)) return state;
      const id = String(payload.id ?? payload.column_id ?? '');
      return {
        ...state,
        columns: state.columns.filter((column) => column.id !== id),
        cards: state.cards.filter((card) => card.column_id !== id),
      };
    }
    case 'board.updated': {
      const board = entity<Record>(payload, 'board');
      if (!board) return state;
      return {
        ...state,
        name: typeof board.name === 'string' ? board.name : state.name,
        archive_at:
          board.archive_at === null || typeof board.archive_at === 'string'
            ? board.archive_at
            : state.archive_at,
        archive_after_days:
          board.archive_after_days === null || typeof board.archive_after_days === 'number'
            ? board.archive_after_days
            : state.archive_after_days,
        tag_colors: Array.isArray(board.tag_colors) ? (board.tag_colors as TagColor[]) : state.tag_colors,
        member_names: Array.isArray(board.member_names)
          ? (board.member_names as BoardState['member_names'])
          : state.member_names,
        share_mode: board.mode === 'ro' || board.mode === 'rw' ? board.mode : state.share_mode,
      };
    }
    case 'board.archived':
      return {
        ...state,
        archived: true,
        archived_at:
          isRecord(payload) && typeof payload.archived_at === 'string'
            ? payload.archived_at
            : state.archived_at,
      };
    case 'board.restored':
      return { ...state, archived: false, archived_at: null };
    case 'comment.created': {
      if (!isRecord(payload) || typeof payload.card_id !== 'string') return state;
      const comment = entity<Comment>(payload, 'comment');
      if (!comment?.id) return state;
      const current = state.comments?.[payload.card_id] ?? [];
      if (current.some((item) => item.id === comment.id)) return state;
      return {
        ...state,
        comments: { ...state.comments, [payload.card_id]: [...current, comment] },
      };
    }
    case 'comment.deleted': {
      if (!isRecord(payload) || typeof payload.card_id !== 'string') return state;
      const commentId = String(payload.comment_id ?? '');
      const current = state.comments?.[payload.card_id];
      if (!commentId || !current) return state;
      return {
        ...state,
        comments: {
          ...state.comments,
          [payload.card_id]: current.filter((item) => item.id !== commentId),
        },
      };
    }
    default:
      return state;
  }
}
