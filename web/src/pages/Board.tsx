/**
 * Board page: composes the live state (hooks/live-board.ts), drag & drop
 * (hooks/useBoardDnd.ts), the notices strip (components/board/BoardNotices.tsx),
 * columns and modals. Card/column/comment updates below keep one rule: merge by
 * id, never blind-append — an SSE echo can land before its own HTTP response.
 */
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { Card, Column, TagColor } from '../api/types';
import { mergeById } from '../hooks/live-board';
import { useBoardDnd } from '../hooks/useBoardDnd';
import { useCommentHandlers } from '../hooks/useCommentHandlers';
import { CardDisplayModal } from '../components/board/CardDisplayModal';
import { CardEditorModal } from '../components/board/CardEditorModal';
import { EMPTY_FILTERS, type BoardFilterState } from '../components/board/BoardFilters';
import { CardGhost } from '../components/board/CardCard';
import { ColumnBoard } from '../components/board/ColumnBoard';
import { QuickFill } from '../components/board/QuickFill';
import { AddColumnForm } from '../components/board/AddColumnForm';
import { BoardNotices } from '../components/board/BoardNotices';
import { BoardHeader } from '../components/board/BoardHeader';
import { AsciiBoardSkeleton } from '../lib/ascii-loaders';
import type { ImportReportState } from '../components/board/ImportBoardDialog';
import { boardCollisionDetection } from '../lib/board-collision';
import { purgeCountdown } from '../lib/purge';
import { PageShell } from '../components/PageShell';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useLiveBoard } from '../hooks/live-board';
import { useT } from '../lib/i18n';

export { purgeCountdown };

export function Board() {
  const t = useT();
  const { token = '' } = useParams<{ token: string }>();
  const location = useLocation();
  const importReport = (location.state as { importReport?: ImportReportState } | null)?.importReport;
  const {
    state,
    setState,
    loading,
    notFound,
    error,
    credential,
    connectionError,
    dismissConnectionError,
    accessLost,
    stale,
    reload,
  } = useLiveBoard(token);
  const [authed, setAuthed] = useState(false);
  const [openCard, setOpenCard] = useState<Card | null>(null);
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  const [filters, setFilters] = useState<BoardFilterState>(EMPTY_FILTERS);
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const { sensors, activeCard, activeColumn, activeCardColumnId, onDragStart, onDragCancel, onDragEnd } =
    useBoardDnd({
      state,
      setState,
      credential,
      onError: setActionError,
      onToast: setToast,
      reload,
    });
  const { onCommentsLoaded, onCommentAdded, onCommentDeleted } = useCommentHandlers(setState);

  useEffect(() => {
    api
      .me()
      .then(() => setAuthed(true))
      .catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const readOnly = !state || state.archived || state.level === 'ro';
  /* Checking a card off is its own write: it must NOT go through the editor,
     and it must survive its own SSE echo (the state is merged by id, and any
     older echo for the same card would otherwise re-open the checkbox). */
  async function toggleDone(card: Card) {
    if (!state || readOnly) return;
    const next = !card.done;
    setState((current) =>
      current
        ? {
            ...current,
            cards: current.cards.map((item) => (item.id === card.id ? { ...item, done: next } : item)),
          }
        : current,
    );
    setOpenCard((current) => (current && current.id === card.id ? { ...current, done: next } : current));
    try {
      const updated = await api.patchCard(card.id, { done: next }, credential);
      setState((current) =>
        current
          ? { ...current, cards: current.cards.map((item) => (item.id === updated.id ? updated : item)) }
          : current,
      );
      setOpenCard((current) => (current && current.id === updated.id ? updated : current));
    } catch (cause) {
      // Roll back ONLY this card: a whole-state snapshot would discard whatever
      // teammates changed over SSE while the request was in flight.
      setState((current) =>
        current
          ? {
              ...current,
              cards: current.cards.map((item) => (item.id === card.id ? { ...item, done: card.done } : item)),
            }
          : current,
      );
      setOpenCard((current) =>
        current && current.id === card.id ? { ...current, done: card.done } : current,
      );
      setActionError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  function onCardCreated(card: Card) {
    // Round-4 dedupe: the SSE card.created event can land BEFORE the POST
    // response resolves on fast streams — appending blindly rendered the card
    // twice (one DOM node per path). Upsert by id instead.
    setState((current) =>
      current
        ? {
            ...current,
            cards: current.cards.some((item) => item.id === card.id)
              ? current.cards.map((item) => (item.id === card.id ? card : item))
              : [...current.cards, card],
          }
        : current,
    );
  }

  function onColumnUpdated(column: Column) {
    setState((current) =>
      current
        ? { ...current, columns: current.columns.map((item) => (item.id === column.id ? column : item)) }
        : current,
    );
  }

  function onColumnDeleted(columnId: string) {
    setState((current) =>
      current
        ? {
            ...current,
            columns: current.columns.filter((column) => column.id !== columnId),
            cards: current.cards.filter((card) => card.column_id !== columnId),
          }
        : current,
    );
  }

  function onTagColors(palette: TagColor[]) {
    setState((current) => (current ? { ...current, tag_colors: palette } : current));
  }

  async function download(format: 'md' | 'json') {
    if (!state) return;
    try {
      const blob = await api.exportBoard(state.id, format, credential);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${state.name}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setActionError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  if (loading && !state) {
    return (
      <PageShell wide>
        <AsciiBoardSkeleton label={t('board.loading')} />
      </PageShell>
    );
  }

  if (notFound) {
    return (
      <PageShell>
        <div className="flex flex-col gap-3 py-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t('board.not_found_title')}</h1>
          <p className="text-sm text-ash">{t('board.not_found_hint')}</p>
          {/* Anonymous link holders get bounced to /auth by /boards — their exit
              is the landing (fresh link / create account), not a login loop. */}
          <Link
            to={authed ? '/boards' : '/'}
            className="text-sm text-indigo underline-offset-4 hover:underline"
          >
            {authed ? t('board.not_found_home') : t('board.not_found_home_anon')}
          </Link>
        </div>
      </PageShell>
    );
  }

  if (accessLost) {
    return (
      <PageShell>
        <div className="flex flex-col gap-3 py-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t('board.access_lost_title')}</h1>
          <p className="text-sm text-ash">{t('board.access_lost_hint')}</p>
          <Link
            to={authed ? '/boards' : '/'}
            className="text-sm text-indigo underline-offset-4 hover:underline"
          >
            {authed ? t('board.not_found_home') : t('board.not_found_home_anon')}
          </Link>
        </div>
      </PageShell>
    );
  }

  if (!state) {
    return (
      <PageShell>
        <p role="alert" className="text-sm text-ash">
          {error ?? t('common.error')}
        </p>
      </PageShell>
    );
  }

  const sortedColumns = [...state.columns].sort((a, b) => a.position - b.position);
  const needle = filters.text.trim().toLowerCase();
  const filteredCards = state.cards.filter((card) => {
    if (filters.assignee && card.assignee !== filters.assignee) return false;
    // Multi-choice tags: a card matches when it carries ANY selected tag.
    if (filters.tags.length > 0 && !filters.tags.some((tag) => card.tags.includes(tag))) return false;
    if (needle && !`${card.title} ${card.description ?? ''}`.toLowerCase().includes(needle)) return false;
    return true;
  });

  return (
    <PageShell wide>
      <div className="flex flex-col gap-4">
        <BoardHeader
          state={state}
          token={token}
          readOnly={readOnly}
          authed={authed}
          filters={filters}
          onFilters={setFilters}
          shown={filteredCards.length}
          onQuickFill={() => setQuickFillOpen(true)}
          onDownload={(format) => void download(format)}
          onSettings={() => navigate(`/b/${token}/settings`)}
        />

        <BoardNotices
          state={state}
          connectionError={connectionError}
          dismissConnectionError={dismissConnectionError}
          stale={stale}
          actionError={actionError}
          importReport={importReport}
        />

        {state.cards.length === 0 && !state.archived && (
          <div className="rounded-lg border border-dashed border-border bg-surface-muted p-4">
            <p className="text-sm">{t('board.empty')}</p>
            {readOnly ? (
              <p className="text-xs text-ash">{t('board.empty_readonly_hint')}</p>
            ) : (
              <>
                <p className="text-xs text-ash">{t('board.empty_hint')}</p>
                <p className="text-xs text-mist">{t('board.empty_agent_hint')}</p>
              </>
            )}
          </div>
        )}
        {/* An archived EMPTY board gets no "add a card" invitation: the archived
            banner above already says what matters (read-only + purge date). */}

        <DndContext
          sensors={sensors}
          collisionDetection={boardCollisionDetection}
          onDragStart={onDragStart}
          onDragCancel={onDragCancel}
          onDragEnd={(event) => void onDragEnd(event)}
        >
          <SortableContext
            items={sortedColumns.map((column) => column.id)}
            strategy={horizontalListSortingStrategy}
          >
            <div
              data-testid="board-columns"
              className="flex items-start snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:snap-none"
            >
              {sortedColumns.map((column) => (
                <ColumnBoard
                  key={column.id}
                  boardId={state.id}
                  column={column}
                  columns={sortedColumns}
                  cards={filteredCards
                    .filter((card) => card.column_id === column.id)
                    .sort((a, b) => a.position - b.position)}
                  members={state.member_names.map((member) => member.name)}
                  tagColors={state.tag_colors}
                  activeCardColumnId={activeCardColumnId}
                  dragging={activeCard !== null}
                  token={credential}
                  readOnly={readOnly}
                  onOpenCard={setOpenCard}
                  onToggleDone={(card) => void toggleDone(card)}
                  onCardCreated={onCardCreated}
                  onColumnUpdated={onColumnUpdated}
                  onColumnDeleted={onColumnDeleted}
                />
              ))}

              {!readOnly && (
                <AddColumnForm
                  state={state}
                  setState={setState}
                  credential={credential}
                  onError={setActionError}
                />
              )}
            </div>
          </SortableContext>

          <DragOverlay
            dropAnimation={reduced ? null : { duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}
          >
            {activeCard ? (
              <div className="w-[17rem] max-w-[calc(100vw-2rem)] scale-[1.02]">
                <CardGhost card={activeCard} tagColors={state.tag_colors} />
              </div>
            ) : activeColumn ? (
              <div className="w-[17rem] max-w-[calc(100vw-2rem)] scale-[1.02] rounded-lg border border-border bg-surface-2 p-3 text-sm font-semibold text-foreground">
                {activeColumn.name}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      {toast && (
        <div
          data-testid="board-toast"
          role="status"
          className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-foreground"
        >
          {toast}
        </div>
      )}

      <QuickFill
        boardId={state.id}
        columns={sortedColumns}
        token={credential}
        open={quickFillOpen}
        onOpenChange={setQuickFillOpen}
        onAdded={(cards) =>
          setState((current) => (current ? { ...current, cards: mergeById(current.cards, cards) } : current))
        }
      />

      <CardDisplayModal
        card={openCard}
        comments={state.comments?.[openCard?.id ?? ''] ?? []}
        tagColors={state.tag_colors}
        creator={state.level === 'creator'}
        token={credential}
        readOnly={readOnly}
        onClose={() => setOpenCard(null)}
        onEdit={(card) => {
          setOpenCard(null);
          setEditingCard(card);
        }}
        onToggleDone={(card) => void toggleDone(card)}
        onCommentsLoaded={onCommentsLoaded}
        onCommentAdded={onCommentAdded}
        onCommentDeleted={onCommentDeleted}
        onDeleted={(cardId) =>
          setState((current) =>
            current ? { ...current, cards: current.cards.filter((card) => card.id !== cardId) } : current,
          )
        }
      />

      <CardEditorModal
        boardId={state.id}
        card={editingCard}
        members={state.member_names.map((member) => member.name)}
        tagColors={state.tag_colors}
        creator={state.level === 'creator'}
        token={credential}
        readOnly={readOnly}
        onClose={() => setEditingCard(null)}
        onTagColors={onTagColors}
        onSaved={(card) => {
          setState((current) =>
            current
              ? { ...current, cards: current.cards.map((item) => (item.id === card.id ? card : item)) }
              : current,
          );
          // Saving lands the user back on the read view, not on a closed dialog
          // with no confirmation of what the card now says.
          setOpenCard(card);
        }}
      />
    </PageShell>
  );
}
