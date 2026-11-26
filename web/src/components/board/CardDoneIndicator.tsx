/**
 * Done indicator in the card's display header, three shapes:
 * read-only board → a mark, not a control (a disabled checkbox invites a click
 * that can never work); done → the tick only appears once checked (the
 * strikethrough already says "done"); otherwise a real toggle button.
 */
import { Check } from 'lucide-react';
import type { Card } from '../../api/types';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';

export function CardDoneIndicator({
  card,
  readOnly,
  onToggleDone,
}: {
  card: Card;
  readOnly: boolean;
  onToggleDone: (card: Card) => void;
}) {
  const t = useT();

  if (readOnly) {
    return (
      <span
        data-testid="card-done-mark"
        aria-hidden="true"
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border',
          card.done
            ? 'border-indigo bg-indigo text-primary-foreground'
            : 'border-border-muted text-transparent',
        )}
      >
        <Check className="size-3.5" strokeWidth={3} />
      </span>
    );
  }

  if (card.done) {
    return (
      <span
        data-testid="card-done-mark"
        aria-hidden="true"
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border border-indigo bg-indigo text-primary-foreground"
      >
        <Check className="size-3.5" strokeWidth={3} />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onToggleDone(card)}
      aria-pressed={false}
      aria-label={t('board.mark_done')}
      data-testid="card-done-toggle"
      className={cn(
        'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
        'border-border-muted text-transparent hover:border-border-hover',
      )}
    >
      <Check className="size-3.5" aria-hidden="true" strokeWidth={3} />
    </button>
  );
}
