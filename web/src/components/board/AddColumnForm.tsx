/** Inline "add column" form/closed toggle at the trailing edge of the column row. */
import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { BoardState } from '../../api/types';
import { mergeById } from '../../hooks/live-board';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { useT } from '../../lib/i18n';
import type { Dispatch, SetStateAction } from 'react';

export function AddColumnForm({
  state,
  setState,
  credential,
  onError,
}: {
  state: BoardState;
  setState: Dispatch<SetStateAction<BoardState | null>>;
  credential: string | null;
  onError: (message: string) => void;
}) {
  const t = useT();
  const [addingColumn, setAddingColumn] = useState(false);
  const [columnAdding, setColumnAdding] = useState(false);
  const [columnName, setColumnName] = useState('');

  async function addColumn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (columnAdding || !columnName.trim()) return;
    setColumnAdding(true);
    try {
      const column = await api.createColumn(state.id, columnName.trim(), credential);
      // Upsert, never blind append: through a slow tunnel the SSE echo can land
      // before this response and a blind append rendered the column twice.
      setState((current) =>
        current ? { ...current, columns: mergeById(current.columns, [column]) } : current,
      );
      setColumnName('');
      setAddingColumn(false);
    } catch (cause) {
      onError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setColumnAdding(false);
    }
  }

  return (
    <div className="w-[calc(100vw-2rem)] shrink-0 snap-start lg:w-[17rem]">
      {addingColumn ? (
        <form
          onSubmit={addColumn}
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-2"
        >
          <Input
            aria-label={t('board.column_name')}
            value={columnName}
            onChange={(event) => setColumnName(event.target.value)}
            placeholder={t('board.column_name')}
            autoFocus
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={columnAdding || !columnName.trim()}>
              {t('common.add')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAddingColumn(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="outline" className="w-full" onClick={() => setAddingColumn(true)}>
          {t('board.add_column')}
        </Button>
      )}
    </div>
  );
}
