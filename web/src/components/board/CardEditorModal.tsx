import { useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Card, TagColor } from '../../api/types';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input, Label } from '../ui/input';
import { useT } from '../../lib/i18n';
import { TagPicker } from './TagPicker';

/**
 * Card editor — the WRITE surface, reached from the display modal's Edit button.
 *
 * Round-2 pilot feedback split the one modal into two: reading a card and
 * changing it are different intents, and an edit form that opens on every click
 * turns a read into a near-miss. This dialog only edits (title, description,
 * assignee, tags, deadline); the done flag lives on the display modal because
 * checking a card off is the one write a reader wants without a form.
 */
export function CardEditorModal({
  boardId,
  card,
  members,
  tagColors,
  creator,
  token,
  readOnly,
  onClose,
  onSaved,
  onTagColors,
}: {
  boardId: string;
  card: Card | null;
  members: string[];
  tagColors: TagColor[];
  creator: boolean;
  token: string | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (card: Card) => void;
  onTagColors: (palette: TagColor[]) => void;
}) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [dueAt, setDueAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setTitle(card?.title ?? '');
    setDescription(card?.description ?? '');
    setAssignee(card?.assignee ?? '');
    setTags(card?.tags ?? []);
    setDueAt(card?.due_at?.slice(0, 10) ?? '');
    setError(null);
  }, [card?.id]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || pending) return;
    setPending(true);
    setError(null);
    try {
      const updated = await api.patchCard(
        card.id,
        {
          title: title.trim(),
          description: description.trim() ? description : null,
          assignee: assignee || null,
          tags,
          due_at: dueAt || null,
        },
        token,
      );
      onSaved(updated);
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function recolor(name: string, color: string) {
    try {
      onTagColors(await api.setTagColors(boardId, { [name]: color }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  const colorFor = (name: string) => tagColors.find((tag) => tag.name === name)?.color ?? '#7c7c7c';

  return (
    <Dialog open={card !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        data-testid="card-editor-modal"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:top-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-none"
      >
        <DialogHeader>
          <DialogTitle>{t('board.card_edit')}</DialogTitle>
          <DialogDescription>
            {card?.done ? t('board.card_done') : t('board.card_edit_mode')}
          </DialogDescription>
        </DialogHeader>
        {card && (
          <form className="flex flex-col gap-3" onSubmit={save}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-title">{t('board.card_title')}</Label>
              <Input
                id="card-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={200}
                disabled={readOnly}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-description">{t('board.card_description')}</Label>
              <textarea
                id="card-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={5000}
                rows={5}
                disabled={readOnly}
                className="w-full rounded-md border border-input bg-canvas px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-mist hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-assignee">{t('board.card_assignee')}</Label>
                <select
                  id="card-assignee"
                  value={assignee}
                  onChange={(event) => setAssignee(event.target.value)}
                  disabled={readOnly}
                  className="h-10 w-full rounded-md border border-input bg-canvas px-3 text-sm text-foreground outline-none transition-colors hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                >
                  <option value="">{t('board.no_assignee')}</option>
                  {members.map((member) => (
                    <option key={member} value={member}>
                      {member}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="card-due">{t('board.due_date')}</Label>
                <Input
                  id="card-due"
                  type="date"
                  value={dueAt}
                  onChange={(event) => setDueAt(event.target.value)}
                  disabled={readOnly}
                />
              </div>
            </div>
            <TagPicker
              id="card-tags"
              tags={tags}
              palette={tagColors}
              readOnly={readOnly}
              onChange={setTags}
            />
            {creator && tags.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-ash">{t('board.tag_colors')}</span>
                <div className="flex flex-wrap gap-2">
                  {tags.map((tag) => (
                    <label key={tag} className="inline-flex items-center gap-1.5 text-xs text-ash">
                      <span className="size-4 overflow-hidden rounded-sm border border-border-muted">
                        <input
                          type="color"
                          aria-label={`${t('board.tag_color_for')} ${tag}`}
                          value={colorFor(tag)}
                          onChange={(event) => void recolor(tag, event.target.value)}
                          className="size-6 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </span>
                      {tag}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-ash">
                {error}
              </p>
            )}
            <DialogFooter className="flex-wrap">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              {!readOnly && (
                <Button type="submit" disabled={pending}>
                  {t('board.card_save')}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
