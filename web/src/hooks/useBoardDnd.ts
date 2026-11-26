/**
 * Board drag & drop orchestration (dnd-kit): sensors, the dragged entity, and
 * the drop handler. Cards are BOTH draggable and droppable (droppable ids are
 * namespaced `card:` — dnd-kit forbids shared ids); columns sort horizontally.
 *
 * Drops send NEIGHBOUR card ids, never an index: the server ranks the card
 * between them, so a concurrent insert elsewhere in the column cannot shift
 * where it lands (round-3 arbitrary drop; planning in hooks/live-board/dnd.ts).
 */
import {
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, api } from '../api/client';
import type { BoardState, Card, Column } from '../api/types';
import { boardKeyboardCoordinates } from '../lib/board-keyboard';
import { useT } from '../lib/i18n';
import { applyCardDrop, dropColumnFor, planCardMove, planColumnMove, respaceColumn } from './live-board';

export interface BoardDnd {
  sensors: ReturnType<typeof useSensors>;
  activeCard: Card | null;
  activeColumn: Column | null;
  activeCardColumnId: string | null;
  onDragStart: (event: DragStartEvent) => void;
  onDragCancel: () => void;
  onDragEnd: (event: DragEndEvent) => Promise<void>;
}

export function useBoardDnd({
  state,
  setState,
  credential,
  onError,
  onToast,
  reload,
}: {
  state: BoardState | null;
  setState: Dispatch<SetStateAction<BoardState | null>>;
  credential: string | null;
  onError: (message: string) => void;
  onToast: (message: string) => void;
  reload: () => Promise<void>;
}): BoardDnd {
  const t = useT();
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );

  const activeCard = state?.cards.find((card) => card.id === activeId) ?? null;
  const activeColumn = state?.columns.find((column) => column.id === activeId) ?? null;
  const activeCardColumnId = activeCard?.column_id ?? null;

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  async function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    if (!state) return;
    const overId = event.over ? String(event.over.id) : null;
    const movedColumn = state.columns.find((column) => column.id === event.active.id);

    if (movedColumn) {
      const target = state.columns.find((column) => column.id === overId) ?? dropColumnFor(state, overId);
      if (!target || target.id === movedColumn.id) return;
      const plan = planColumnMove(state.columns, movedColumn.id, target.id);
      if (!plan) return;
      const previousColumns = state.columns;
      setState((current) => (current ? { ...current, columns: plan.columns } : current));
      try {
        const updated = await api.patchColumn(movedColumn.id, { position: plan.index }, credential);
        setState((current) =>
          current
            ? {
                ...current,
                columns: current.columns.map((column) => (column.id === updated.id ? updated : column)),
              }
            : current,
        );
      } catch (cause) {
        setState((current) => (current ? { ...current, columns: previousColumns } : current));
        onError(cause instanceof ApiError ? cause.hint : t('common.error'));
      }
      return;
    }

    const plan = planCardMove(state, String(event.active.id), overId);
    if (!plan) return;

    const previousCard = plan.card;
    // Optimistic reorder: the card lands at its slot immediately, and the
    // column is re-spaced locally so the visual order matches the drop before
    // the server answers.
    setState((current) => (current ? { ...current, cards: applyCardDrop(current.cards, plan) } : current));
    if (plan.append) onToast(t('board.moved_to_end'));
    try {
      // Send the drop neighbours, not an index: the server ranks the card
      // between them, so a concurrent insert elsewhere in the column cannot
      // shift where this card lands (round-3 arbitrary drop).
      const moved = await api.moveCard(
        plan.card.id,
        { column: plan.target.id, before: plan.before, after: plan.after },
        credential,
      );
      // Re-space the whole destination column from the SERVER's rank rather than
      // swapping one card: during the optimistic phase the column is a locally
      // invented sequence, and patching a single card into it left the visual
      // order one slot off until the next reload.
      setState((current) =>
        current
          ? {
              ...current,
              cards: respaceColumn(
                current.cards.map((item) => (item.id === moved.id ? moved : item)),
                moved.column_id,
              ),
            }
          : current,
      );
      // The optimistic spacing is a guess about ranks the server may have
      // renumbered (an exhausted gap triggers a renumber of the whole column).
      // Re-read the board once the move is acknowledged so what is on screen is
      // the stored order, not an approximation of it.
      void reload();
    } catch (cause) {
      // Roll back ONLY the moved card: a whole-state snapshot would discard
      // teammate changes that arrived over SSE while the move was in flight.
      setState((current) =>
        current
          ? {
              ...current,
              cards: current.cards.map((item) => (item.id === previousCard.id ? previousCard : item)),
            }
          : current,
      );
      onError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return {
    sensors,
    activeCard,
    activeColumn,
    activeCardColumnId,
    onDragStart,
    onDragCancel: () => setActiveId(null),
    onDragEnd,
  };
}
