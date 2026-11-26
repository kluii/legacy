import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Fragment, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Card, Column, TagColor } from '../../api/types';
import { GripHorizontal, Pencil, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { AddCardModal } from './AddCardModal';
import { CardCard } from './CardCard';

/**
 * A thin droppable gap between two cards (round-3 arbitrary drop).
 *
 * The gap names its neighbours in its id (`slot:<col>:gap:<before>:<after>`,
 * `_` at a column edge): an index would count the FILTERED rendered list and
 * point at the wrong cards the moment a filter is on, while a neighbour id
 * means the same thing with or without a filter.
 */
function DropSlot({
  columnId,
  beforeId,
  afterId,
  dragging,
}: {
  columnId: string;
  beforeId: string | null;
  afterId: string | null;
  dragging: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `slot:${columnId}:gap:${beforeId ?? '_'}:${afterId ?? '_'}`,
    data: { type: 'slot', columnId },
  });
  return (
    <li
      ref={setNodeRef}
      aria-hidden="true"
      data-testid={`drop-slot-${columnId}`}
      data-over={isOver || undefined}
      className={cn(
        // 8px of grab area, invisible at rest. While any drag runs every slot
        // shows faintly, so "where can I put this?" has an answer before the
        // pointer has to hunt the 8px bands; the hovered band turns solid.
        'h-2 -my-1 list-none rounded-full transition-colors',
        isOver ? 'bg-indigo' : dragging ? 'bg-border-soft/60' : 'bg-transparent',
      )}
    />
  );
}

export function ColumnBoard({
  boardId,
  column,
  columns,
  cards,
  members,
  tagColors,
  activeCardColumnId,
  dragging = false,
  token,
  readOnly,
  onOpenCard,
  onToggleDone,
  onCardCreated,
  onColumnUpdated,
  onColumnDeleted,
}: {
  boardId: string;
  column: Column;
  columns: Column[];
  cards: Card[];
  members: string[];
  tagColors: TagColor[];
  activeCardColumnId: string | null;
  /** True while any card drag runs: slot guides become faintly visible. */
  dragging?: boolean;
  token: string | null;
  readOnly: boolean;
  onOpenCard: (card: Card) => void;
  onToggleDone: (card: Card) => void;
  onCardCreated: (card: Card) => void;
  onColumnUpdated: (column: Column) => void;
  onColumnDeleted: (columnId: string) => void;
}) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isOver,
    isDragging,
  } = useSortable({
    id: column.id,
    data: { type: 'column', columnId: column.id },
    disabled: readOnly,
    transition: { duration: 120, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
  });
  const [addingCard, setAddingCard] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(column.name);
  const [error, setError] = useState<string | null>(null);

  async function rename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (!value || value === column.name) {
      setRenaming(false);
      return;
    }
    try {
      onColumnUpdated(await api.patchColumn(column.id, { name: value }, token));
      setRenaming(false);
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  async function removeColumn() {
    if (!globalThis.confirm?.(t('board.column_delete_confirm', { name: column.name, count: cards.length })))
      return;
    try {
      await api.deleteColumn(column.id, token);
      onColumnDeleted(column.id);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  const crossColumnTarget = isOver && activeCardColumnId !== null && activeCardColumnId !== column.id;

  return (
    <section
      ref={setNodeRef}
      data-testid={`column-${column.id}`}
      data-over={isOver || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex w-[calc(100vw-2rem)] shrink-0 snap-start flex-col gap-2 rounded-lg border border-border-soft bg-surface-muted p-2 motion-reduce:transition-none lg:w-[17rem]',
        crossColumnTarget && 'outline outline-2 -outline-offset-2 outline-ring/50',
        isDragging && 'opacity-40',
      )}
      aria-label={column.name}
    >
      <header className="flex items-center gap-2 px-1">
        {renaming ? (
          <form onSubmit={rename} className="flex min-w-0 flex-1 items-center gap-1">
            <Input
              aria-label={t('board.column_name')}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-9 text-sm"
              autoFocus
            />
            <Button type="submit" size="sm" variant="ghost">
              {t('common.save')}
            </Button>
          </form>
        ) : (
          <>
            {/* A long column name used to be cut to an ellipsis the moment it
                passed the header width, so two columns both read "En attente
                de valida…" and were indistinguishable. It now wraps to as many
                lines as the name needs — the contract caps a name at 64
                characters, so the worst case is three lines, and a column that
                says what it is beats a tidy header that does not. */}
            <h2 className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-foreground">
              {column.name}
            </h2>
            {!readOnly && (
              <div className="flex items-center">
                <button
                  type="button"
                  ref={setActivatorNodeRef}
                  {...attributes}
                  {...listeners}
                  aria-label={t('board.column_drag')}
                  className="cursor-grab touch-none rounded-sm p-1 text-mist opacity-60 outline-none hover:text-ash hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
                >
                  <GripHorizontal className="size-3.5" aria-hidden="true" />
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t('board.column_rename')}
                  onClick={() => {
                    setName(column.name);
                    setRenaming(true);
                  }}
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t('board.column_delete')}
                  onClick={() => void removeColumn()}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </>
        )}
      </header>

      <ul className="flex min-h-10 flex-col gap-2">
        {!readOnly && (
          <DropSlot columnId={column.id} beforeId={null} afterId={cards[0]?.id ?? null} dragging={dragging} />
        )}
        {cards.map((card, index) => (
          <Fragment key={card.id}>
            <CardCard
              card={card}
              index={index}
              tagColors={tagColors}
              readOnly={readOnly}
              onOpen={onOpenCard}
              onToggleDone={onToggleDone}
            />
            {!readOnly && (
              <DropSlot
                columnId={column.id}
                beforeId={card.id}
                afterId={cards[index + 1]?.id ?? null}
                dragging={dragging}
              />
            )}
          </Fragment>
        ))}
      </ul>
      {crossColumnTarget && (
        <div
          data-testid="drop-slot"
          aria-hidden="true"
          className="mx-1 h-0.5 rounded-full bg-indigo shadow-[0_0_0_1px_rgba(103,152,255,0.25)]"
        />
      )}

      {!readOnly && (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 justify-start px-1 font-mono text-[11px] uppercase tracking-wide text-mist"
            onClick={() => setAddingCard(true)}
          >
            + {t('board.add_card')}
          </Button>
          <AddCardModal
            boardId={boardId}
            column={column}
            columns={columns}
            members={members}
            tagColors={tagColors}
            token={token}
            open={addingCard}
            onOpenChange={setAddingCard}
            onCardCreated={onCardCreated}
          />
        </>
      )}
      {error && (
        <p role="alert" className="px-1 text-xs text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
