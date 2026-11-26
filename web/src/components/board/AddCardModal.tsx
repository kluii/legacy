import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ApiError, api } from '../../api/client';
import type { Card, Column, TagColor } from '../../api/types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input, Label } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { TagPicker } from './TagPicker';

/**
 * New-card composer (round-2 pilot feedback: "the new card modal is horrible").
 *
 * The old dialog was a six-field form stacked top to bottom with a column
 * dropdown above the title — the one thing nobody types first, and a wall of
 * inputs for the one-line "add a card" that is most of the usage. The composer
 * now asks for the title, states where the card will land, and keeps every
 * other field behind one disclosure. Nothing is lost; the common path is one
 * field and Enter. The assignee is a member picker (the API rejects a free-text
 * name with 422), never a bare input.
 */
export function AddCardModal({
  boardId,
  column,
  columns,
  members,
  tagColors,
  token,
  open,
  onOpenChange,
  onCardCreated,
}: {
  boardId: string;
  column: Column;
  columns: Column[];
  members: string[];
  tagColors: TagColor[];
  token: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCardCreated: (card: Card) => void;
}) {
  const t = useT();
  const [columnId, setColumnId] = useState(column.id);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [dueAt, setDueAt] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardAdding, setCardAdding] = useState(false);

  useEffect(() => {
    if (!open) return;
    setColumnId(column.id);
    setTitle('');
    setDescription('');
    setAssignee('');
    setNewTags([]);
    setDueAt('');
    setDetailsOpen(false);
    setError(null);
  }, [open, column.id]);

  const detailsFilled = Boolean(description.trim() || assignee || newTags.length > 0 || dueAt);

  async function addCard(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = title.trim();
    if (!value || cardAdding || !columnId) return;
    setCardAdding(true);
    setError(null);
    try {
      const card = await api.createCard(
        boardId,
        {
          title: value,
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(assignee.trim() ? { assignee: assignee.trim() } : {}),
          tags: newTags,
          due_at: dueAt || null,
          column: columnId,
        },
        token,
      );
      onCardCreated(card);
      setTitle('');
      setDescription('');
      setAssignee('');
      setNewTags([]);
      setDueAt('');
      setError(null);
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setCardAdding(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="add-card-modal"
        className="max-sm:top-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(`add-card-title-${column.id}`)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('board.add_card_modal_title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('board.add_card_modal_description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={addCard} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`add-card-title-${column.id}`} className="sr-only">
              {t('board.card_title')}
            </Label>
            <Input
              id={`add-card-title-${column.id}`}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('board.card_title')}
              required
              maxLength={200}
              className="h-11 text-[15px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ash">
            <span>{t('board.add_card_modal_description')}</span>
            <Select value={columnId} onValueChange={setColumnId}>
              <SelectTrigger
                id={`add-card-column-${column.id}`}
                aria-label={t('board.add_card_modal_column')}
                className="h-7 w-auto min-w-[7rem] gap-1 border-none bg-surface-2 px-2 text-[13px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {columns.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <button
            type="button"
            onClick={() => setDetailsOpen((current) => !current)}
            aria-expanded={detailsOpen}
            aria-controls={`add-card-details-${column.id}`}
            className="flex items-center gap-1 self-start rounded-sm text-[13px] font-medium text-ash outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform', detailsOpen && 'rotate-180')}
              aria-hidden="true"
            />
            {t('board.add_card_modal_more')}
            {detailsFilled && !detailsOpen && (
              <span className="size-1.5 rounded-full bg-indigo" aria-hidden="true" />
            )}
          </button>

          <div
            id={`add-card-details-${column.id}`}
            hidden={!detailsOpen}
            className="flex flex-col gap-3 border-t border-border-soft pt-3"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`add-card-description-${column.id}`}>{t('board.card_description')}</Label>
              <textarea
                id={`add-card-description-${column.id}`}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={5000}
                rows={3}
                className="w-full rounded-md border border-input bg-canvas px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-mist hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`add-card-assignee-${column.id}`}>{t('board.card_assignee')}</Label>
                <Select
                  value={assignee || '__none__'}
                  onValueChange={(next) => setAssignee(next === '__none__' ? '' : next)}
                >
                  <SelectTrigger
                    id={`add-card-assignee-${column.id}`}
                    aria-label={t('board.card_assignee')}
                    className="h-9"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t('board.no_assignee')}</SelectItem>
                    {members.map((member) => (
                      <SelectItem key={member} value={member}>
                        {member}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`add-card-due-${column.id}`}>{t('board.due_date')}</Label>
                <Input
                  id={`add-card-due-${column.id}`}
                  type="date"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                />
              </div>
            </div>
            <TagPicker
              id={`add-card-tags-${column.id}`}
              tags={newTags}
              palette={tagColors}
              readOnly={false}
              onChange={setNewTags}
            />
          </div>

          {error && (
            <p role="alert" className="text-xs text-ash">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 border-t border-border-soft pt-3">
            <Button type="submit" size="sm" disabled={!title.trim() || cardAdding}>
              {t('board.add_card')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
