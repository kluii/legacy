import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Card, Column } from '../../api/types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/input';
import { useT } from '../../lib/i18n';

export function QuickFill({
  boardId,
  columns,
  token,
  open,
  onOpenChange,
  onAdded,
}: {
  boardId: string;
  columns: Column[];
  token: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (cards: Card[]) => void;
}) {
  const t = useT();
  const [columnId, setColumnId] = useState(columns[0]?.id ?? '');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0 || !columnId) return;
    setPending(true);
    setError(null);
    setStatus(null);
    try {
      const result = await api.bulkCards(boardId, columnId, lines, token);
      onAdded(result.cards);
      setText('');
      setStatus(t('board.cards_added', { count: result.cards.length }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('board.quick_fill')}</DialogTitle>
          <DialogDescription>{t('board.quick_fill_hint')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quickfill-column">{t('board.quick_fill_column')}</Label>
            <select
              id="quickfill-column"
              value={columnId}
              onChange={(event) => setColumnId(event.target.value)}
              className="h-10 rounded-md border border-input bg-canvas px-3 text-sm text-foreground outline-none transition-colors hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              {columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quickfill-lines" className="sr-only">
              {t('board.quick_fill_hint')}
            </Label>
            <textarea
              id="quickfill-lines"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={t('board.quick_fill_placeholder')}
              rows={5}
              className="w-full rounded-md border border-input bg-canvas px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-mist hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {t('board.quick_fill_submit')}
            </Button>
            {status && (
              <span role="status" className="font-mono text-[11px] text-ash">
                {status}
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="text-xs text-ash">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
