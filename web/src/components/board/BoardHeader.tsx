/**
 * Board page header: title + mode/countdown chips on one row, and the action
 * row (filters, quick fill, exports, settings, connect-agent) on the next —
 * with exports/settings collapsing into a "More" menu under `md` so the first
 * mobile read shows the board, not a wall of text links. Pure presentation
 * over BoardState — the page owns the state and the callbacks.
 */
import { Link } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import type { BoardState } from '../../api/types';
import { CountdownChip } from '../CountdownChip';
import { Button, buttonVariants } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { BoardFilters, type BoardFilterState } from './BoardFilters';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';

export function BoardHeader({
  state,
  token,
  readOnly,
  authed,
  filters,
  onFilters,
  shown,
  onQuickFill,
  onDownload,
  onSettings,
}: {
  state: BoardState;
  token: string;
  readOnly: boolean;
  authed: boolean;
  filters: BoardFilterState;
  onFilters: (next: BoardFilterState) => void;
  shown: number;
  onQuickFill: () => void;
  onDownload: (format: 'md' | 'json') => void;
  onSettings: () => void;
}) {
  const t = useT();
  const usedTags = [...new Set(state.cards.flatMap((card) => card.tags))].sort();

  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{state.name}</h1>
        {/* What the LINK allows — the single most important fact for a first-time
            guest. Creator sees nothing: their powers are obvious from Settings. */}
        {state.level !== 'creator' && (
          <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-fg-muted">
            {state.level === 'rw' && !state.archived ? t('board.mode_rw') : t('board.mode_ro')}
          </span>
        )}
        {state.archived ? (
          <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-ash">
            {t('boards.status_archived')}
          </span>
        ) : (
          <CountdownChip archiveAt={state.archive_at} />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {/* Filter sits in the same row as the other board actions so its
            height and baseline match them (round-3). */}
        <div data-testid="board-filters">
          <BoardFilters
            members={state.member_names.map((member) => member.name)}
            tags={usedTags}
            value={filters}
            shown={shown}
            total={state.cards.length}
            onChange={onFilters}
          />
        </div>
        {!readOnly && (
          <Button type="button" size="sm" variant="outline" onClick={onQuickFill}>
            {t('board.quick_fill')}
          </Button>
        )}

        {/* Desktop: every action inline. Mobile: the secondary actions fold
            into one menu so the first read stays the board, not the chrome. */}
        <div className="hidden items-center gap-2 md:flex">
          <SecondaryActions
            state={state}
            token={token}
            authed={authed}
            onDownload={onDownload}
            onSettings={onSettings}
            itemClassName=""
          />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('board.more')}
              className="md:hidden"
            >
              <MoreHorizontal className="size-3.5" aria-hidden="true" />
              {t('board.more')}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[200px] p-1">
            <SecondaryActions
              state={state}
              token={token}
              authed={authed}
              onDownload={onDownload}
              onSettings={onSettings}
              itemClassName="w-full justify-start"
            />
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
}

/** Exports / settings / connect-agent — the actions after the board's own. */
function SecondaryActions({
  state,
  token,
  authed,
  onDownload,
  onSettings,
  itemClassName,
}: {
  state: BoardState;
  token: string;
  authed: boolean;
  onDownload: (format: 'md' | 'json') => void;
  onSettings: () => void;
  itemClassName: string;
}) {
  const t = useT();
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={itemClassName}
        onClick={() => onDownload('md')}
      >
        {t('board.export_md')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={itemClassName}
        onClick={() => onDownload('json')}
      >
        {t('board.export_json')}
      </Button>
      {state.level === 'creator' && (
        <Button type="button" size="sm" variant="ghost" className={itemClassName} onClick={onSettings}>
          {t('board.settings')}
        </Button>
      )}
      {!authed && state.level !== 'creator' && (
        <Link
          to={`/auth?return=${encodeURIComponent(`/b/${token}`)}`}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-8', itemClassName)}
        >
          {t('board.connect_agent')}
        </Link>
      )}
    </>
  );
}
