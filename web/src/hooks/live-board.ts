/**
 * Live board hook: GET /state once, then reconcile live SSE events
 * (docs/02 §4). The pure reducer lives in live-board/reducer.ts, the drag & drop
 * planning in live-board/dnd.ts — both re-exported here for existing imports.
 */
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, api, openBoardStream } from '../api/client';
import type { BoardState } from '../api/types';
import { t } from '../lib/i18n';
import { applyBoardEvent, isRecord } from './live-board/reducer';

export { applyBoardEvent, mergeById } from './live-board/reducer';
export { applyCardDrop, dropColumnFor, planCardMove, planColumnMove, respaceColumn } from './live-board/dnd';
export type { CardDropPlan } from './live-board/dnd';

export type LiveBoard = {
  state: BoardState | null;
  setState: Dispatch<SetStateAction<BoardState | null>>;
  loading: boolean;
  notFound: boolean;
  error: string | null;
  /** Bearer token for content calls; null means the same-origin session cookie. */
  credential: string | null;
  /** Signed-in visitor auto-connect failed; dismissable onboarding warning. */
  connectionError: string | null;
  dismissConnectionError: () => void;
  /** The server revoked this viewer's access; the stream is stopped. */
  accessLost: boolean;
  /** The live stream is down and retrying; do not pretend it is live. */
  stale: boolean;
  reload: () => Promise<void>;
};

/** GET /state once, then reconcile live SSE events (docs/02 §4). */
const LEVEL_RANK = { ro: 0, rw: 1, creator: 2 } as const;

export function useLiveBoard(token: string): LiveBoard {
  const [state, setState] = useState<BoardState | null>(null);
  const [credential, setCredential] = useState<string | null>(token);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [accessLost, setAccessLost] = useState(false);
  const [stale, setStale] = useState(false);

  const dismissConnectionError = useCallback(() => setConnectionError(null), []);

  const reload = useCallback(async () => {
    try {
      const boards = await api.listBoards(token);
      const board = boards[0];
      if (!board) {
        setNotFound(true);
        return;
      }

      let sessionBoard: (typeof boards)[number] | undefined;
      let signedIn = false;
      try {
        const mine = await api.listBoards(null);
        signedIn = true;
        sessionBoard = mine.find((item) => item.id === board.id);
      } catch {
        sessionBoard = undefined;
      }
      const useSession =
        sessionBoard !== undefined && LEVEL_RANK[sessionBoard.role] >= LEVEL_RANK[board.role];
      const useToken = useSession ? null : token;
      setCredential(useToken);

      if (signedIn && !board.archived) {
        try {
          await api.openLink(board.id, token);
          setConnectionError(null);
        } catch {
          setConnectionError(t('board.connect_failed'));
        }
      }

      const next = await api.boardState(board.id, useToken);
      if (useSession && sessionBoard) next.level = sessionBoard.role;
      setState(next);
      setNotFound(false);
      setError(null);
      setAccessLost(false);
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        (cause.status === 404 || cause.status === 401 || cause.status === 403)
      ) {
        setNotFound(true);
      } else {
        setError(cause instanceof ApiError ? cause.hint : t('common.error'));
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const boardId = state?.id;
    if (!boardId) return;
    let close: () => void = () => undefined;
    close = openBoardStream(
      boardId,
      credential,
      (event) => {
        if (event.type === 'forbidden') {
          setAccessLost(true);
          setStale(false);
          close();
          return;
        }
        if (event.type === 'board.purged') {
          setNotFound(true);
          setState(null);
          setStale(false);
          close();
          return;
        }
        if (event.type === 'snapshot.required') {
          void reload();
          return;
        }
        if (event.type === 'board.updated' && isRecord(event.payload)) {
          const mode = event.payload.mode;
          if ((mode === 'ro' || mode === 'rw') && credential !== null) {
            setState((current) => (current ? { ...current, level: mode } : current));
          }
          if (event.payload.connection_changed === true) void reload();
        }
        setState((current) => (current ? applyBoardEvent(current, event) : current));
      },
      () => setStale(true),
      {
        onStatus: (status) => {
          if (status === 'open') setStale(false);
          if (status === 'reconnecting') setStale(true);
        },
      },
    );
    return close;
  }, [state?.id, credential, token, reload]);

  return {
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
  };
}
