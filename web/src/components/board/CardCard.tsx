import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Check, GripVertical } from 'lucide-react';
import type { Card, TagColor } from '../../api/types';
import { TagChip } from '../TagChip';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

type DueTone = 'overdue' | 'soon' | 'neutral';

function dueTone(dueAt: string): DueTone {
  const due = dueAt.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const dueTime = Date.parse(`${due}T00:00:00.000Z`);
  const todayTime = Date.parse(`${today}T00:00:00.000Z`);
  if (Number.isNaN(dueTime)) return 'neutral';
  const days = Math.round((dueTime - todayTime) / 86_400_000);
  if (days < 0) return 'overdue';
  if (days <= 2) return 'soon';
  return 'neutral';
}

/**
 * The visual body of a card: title, description, tags, assignee, deadline.
 * Shared by the board card and the drag-overlay ghost so both look identical.
 */
function CardBody({
  card,
  tagColors,
  onOpen,
  isDragging = false,
}: {
  card: Card;
  tagColors: TagColor[];
  onOpen?: (card: Card) => void;
  isDragging?: boolean;
}) {
  const colorFor = (name: string) => tagColors.find((tag) => tag.name === name)?.color;
  const tone = card.due_at ? dueTone(card.due_at) : null;

  return (
    <button
      type="button"
      // dnd-kit ends a drag with a click on the element under the pointer; without
      // this guard, dropping a card also opened its modal.
      onClick={() => {
        if (isDragging) return;
        onOpen?.(card);
      }}
      className="min-w-0 flex-1 cursor-grab rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
    >
      <span
        className={cn(
          'block break-words text-sm font-medium leading-snug',
          card.done ? 'text-ash line-through decoration-border-muted' : 'text-foreground',
        )}
      >
        {card.title}
      </span>
      {card.description && (
        <span className="mt-1 line-clamp-2 block break-words text-[13px] leading-relaxed text-ash">
          {card.description}
        </span>
      )}
      {(card.tags.length > 0 || card.assignee || card.due_at) && (
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          {card.tags.map((tag) => (
            <TagChip key={tag} tag={tag} color={colorFor(tag)} />
          ))}
          {card.assignee && (
            <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-ash">
              <span
                aria-hidden="true"
                className="inline-flex size-4 items-center justify-center rounded-full bg-canvas text-[9px] text-mist"
              >
                {initials(card.assignee)}
              </span>
              {card.assignee}
            </span>
          )}
          {card.due_at && tone && (
            <span
              data-testid="due-chip"
              data-tone={tone}
              className={cn(
                'rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums',
                tone === 'soon' && 'border-indigo/50 text-indigo',
                tone === 'overdue' && 'border-border text-fg-muted line-through',
                tone === 'neutral' && 'border-border text-fg-muted',
              )}
            >
              {card.due_at.slice(0, 10)}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

/** Static, full-fidelity clone used by the DragOverlay while a card is being dragged. */
export function CardGhost({ card, tagColors }: { card: Card; tagColors: TagColor[] }) {
  return (
    <div className="group rounded-lg border border-border bg-surface p-3">
      <div className="flex items-start gap-1.5">
        <CardBody card={card} tagColors={tagColors} />
      </div>
    </div>
  );
}

export function CardCard({
  card,
  index,
  tagColors,
  readOnly,
  onOpen,
  onToggleDone,
}: {
  card: Card;
  /** Position in the rendered column, used by the collision resolver. */
  index: number;
  tagColors: TagColor[];
  readOnly: boolean;
  onOpen: (card: Card) => void;
  onToggleDone: (card: Card) => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: card.id,
    data: { type: 'card', columnId: card.column_id, index },
    disabled: readOnly,
  });

  // A card is BOTH draggable and droppable. It has to be a droppable target for
  // the board collision resolver: the pointer's position inside a card is what
  // decides whether the dropped card goes above or below it. Without this the
  // only things under the pointer were the 8px gaps between cards, and an aimed
  // drop kept missing them (round-3, second report).
  const { setNodeRef: setDropRef } = useDroppable({
    id: `card:${card.id}`,
    data: { type: 'card', columnId: card.column_id, index },
    disabled: readOnly,
  });

  const attach = (node: HTMLElement | null) => {
    setNodeRef(node);
    setDropRef(node);
  };

  // The whole card is the drag handle (round-3: "catch the card wherever I click
  // on it"). The listeners live on the <li> so a press anywhere starts a drag;
  // MouseSensor's `activationConstraint.distance = 8` is what still allows a
  // plain click to open the card, so nothing inside needs to block pointerdown.
  // The single exception is the done checkbox, which must never arm a drag.
  //
  // The source stays in place as a faded placeholder; the DragOverlay carries a
  // full-fidelity ghost. Never apply the draggable transform here — applying it
  // made the original card follow the pointer underneath the ghost (the
  // stretched-and-transparent artifact reported on the pilot instance).
  return (
    <li
      ref={attach}
      data-testid={`card-${card.id}`}
      {...(readOnly ? {} : attributes)}
      {...(readOnly ? {} : listeners)}
      aria-label={readOnly ? undefined : `${t('board.drag_handle')}: ${card.title}`}
      className={cn(
        'group rounded-lg border bg-surface p-3 transition-colors',
        !readOnly && 'cursor-grab touch-none active:cursor-grabbing',
        // The source card stays in place as a PLACEHOLDER: a dashed outline and a
        // mostly-transparent fill, so it reads as "this slot is empty right now"
        // rather than as a second copy of the card being dragged.
        isDragging && 'border-dashed border-border bg-surface/40 opacity-40',
        !isDragging && 'border-border-soft hover:border-border',
      )}
    >
      <div className="flex items-start gap-1.5">
        {!readOnly && (
          /* Checked off from the card itself: it is the most frequent write on
             a board, and routing it through a modal made it feel secondary. */
          <button
            type="button"
            role="checkbox"
            aria-checked={card.done}
            aria-label={`${card.done ? t('board.reopen_card') : t('board.mark_done')} ${card.title}`}
            data-testid="card-done-checkbox"
            /* Stop the pointer sequence dnd-kit listens to, otherwise pressing
               the checkbox arms a drag and the click never resolves. */
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onToggleDone(card);
            }}
            /* 40px hit area on mobile: the 16px visual box sits centered in a
               padded button, so a thumb doesn't have to snipe the square. */
            className="mt-0.5 flex size-10 shrink-0 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:size-4 md:p-0"
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex size-4 items-center justify-center rounded border transition-colors',
                card.done
                  ? 'border-indigo bg-indigo text-primary-foreground'
                  : 'border-border-muted text-transparent hover:border-border-hover',
              )}
            >
              <Check className="size-3" aria-hidden="true" strokeWidth={3} />
            </span>
          </button>
        )}
        <CardBody card={card} tagColors={tagColors} onOpen={onOpen} isDragging={isDragging} />
        {!readOnly && (
          /* A visual affordance only: the whole card is the handle, so this icon
             must not swallow the pointer events that start the drag. */
          <span
            aria-hidden="true"
            data-testid="card-drag-hint"
            className="shrink-0 p-0.5 text-mist opacity-0 transition-opacity group-hover:opacity-70"
          >
            <GripVertical className="size-3.5" />
          </span>
        )}
      </div>
    </li>
  );
}
