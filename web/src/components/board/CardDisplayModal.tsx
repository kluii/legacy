/**
 * Read-only card view (round-2 pilot feedback: "a display modal and a new-card
 * modal, two different modals — one when you create the card, one when you
 * display the card content without wanting to modify it").
 *
 * Opening a card used to drop you into an edit form: a field of inputs for
 * something you only wanted to read, and every keystroke one accidental Save
 * away from changing a teammate's card. This view renders the card as content —
 * title, description, tags, assignee, deadline, comments — with the one write
 * the reader actually wants (check it off) and an explicit Edit step.
 *
 * Done indicator: CardDoneIndicator.tsx · comment section: CardComments.tsx.
 */
import { useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { ApiError, api } from '../../api/client';
import type { Card, Comment, TagColor } from '../../api/types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { TagChip } from '../TagChip';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { CardComments } from './CardComments';
import { CardDoneIndicator } from './CardDoneIndicator';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function CardDisplayModal({
  card,
  comments,
  tagColors,
  creator,
  token,
  readOnly,
  onClose,
  onEdit,
  onToggleDone,
  onDeleted,
  onCommentsLoaded,
  onCommentAdded,
  onCommentDeleted,
}: {
  card: Card | null;
  comments: Comment[];
  tagColors: TagColor[];
  creator: boolean;
  token: string | null;
  readOnly: boolean;
  onClose: () => void;
  onEdit: (card: Card) => void;
  onToggleDone: (card: Card) => void;
  onDeleted: (cardId: string) => void;
  onCommentsLoaded: (cardId: string, comments: Comment[]) => void;
  onCommentAdded: (cardId: string, comment: Comment) => void;
  onCommentDeleted: (cardId: string, commentId: string) => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  // A previous card's deletion error must not bleed onto the next card.
  useEffect(() => {
    setError(null);
  }, [card?.id]);

  async function remove() {
    if (!card || !globalThis.confirm?.(t('board.card_delete_confirm'))) return;
    setDeletePending(true);
    try {
      await api.deleteCard(card.id, token);
      onDeleted(card.id);
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setDeletePending(false);
    }
  }

  const colorFor = (name: string) => tagColors.find((tag) => tag.name === name)?.color;
  const due = card?.due_at ? card.due_at.slice(0, 10) : null;

  return (
    <Dialog open={card !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        data-testid="card-display-modal"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:top-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-none"
      >
        <DialogHeader>
          <DialogTitle className="sr-only">{t('board.card_view')}</DialogTitle>
          <DialogDescription className="sr-only">{t('board.card_view')}</DialogDescription>
        </DialogHeader>
        {card && (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-3 pr-6">
              <CardDoneIndicator card={card} readOnly={readOnly} onToggleDone={onToggleDone} />
              <h2
                data-testid="card-display-title"
                className={cn(
                  'min-w-0 flex-1 break-words text-xl font-semibold leading-snug tracking-tight',
                  card.done ? 'text-ash line-through decoration-border-muted' : 'text-foreground',
                )}
              >
                {card.title}
              </h2>
            </div>

            {card.description && (
              <p
                data-testid="card-display-description"
                className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ash"
              >
                {card.description}
              </p>
            )}

            {(card.tags.length > 0 || card.assignee || due) && (
              <div className="flex flex-wrap items-center gap-2 border-b border-border-soft pb-3">
                {card.tags.map((tag) => (
                  <TagChip key={tag} tag={tag} color={colorFor(tag)} />
                ))}
                {card.assignee && (
                  <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ash">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-4 items-center justify-center rounded-full bg-canvas text-[9px] text-mist"
                    >
                      {initials(card.assignee)}
                    </span>
                    {card.assignee}
                  </span>
                )}
                {due && (
                  <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-muted">
                    {due}
                  </span>
                )}
              </div>
            )}

            <CardComments
              key={card.id}
              cardId={card.id}
              comments={comments}
              creator={creator}
              token={token}
              readOnly={readOnly}
              onCommentsLoaded={onCommentsLoaded}
              onCommentAdded={onCommentAdded}
              onCommentDeleted={onCommentDeleted}
            />

            {error && (
              <p role="alert" className="text-sm text-ash">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">
              {!readOnly && (
                <Button type="button" size="sm" variant="outline" onClick={() => onEdit(card)}>
                  <Pencil className="size-3.5" aria-hidden="true" />
                  {t('board.card_edit')}
                </Button>
              )}
              {/* Deleting is destructive and lives apart from the primary edit
                  action, at the far end of the row — not next to it as an
                  equally-weighted ghost button you could hit by accident. */}
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto danger-ink"
                  disabled={deletePending}
                  onClick={() => void remove()}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {t('board.card_delete')}
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
