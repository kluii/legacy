/**
 * Comment mutations on the live board state. Every write flows through
 * mergeComments (dedupe by id, keep created_at order) or an id filter, so an
 * SSE echo arriving before/after its own HTTP response can never duplicate a row.
 */
import type { Dispatch, SetStateAction } from 'react';
import type { BoardState, Comment } from '../api/types';

function mergeComments(existing: Comment[], incoming: Comment[]): Comment[] {
  const merged = [...existing];
  for (const comment of incoming) {
    if (!merged.some((item) => item.id === comment.id)) merged.push(comment);
  }
  return merged.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function useCommentHandlers(setState: Dispatch<SetStateAction<BoardState | null>>) {
  const mergeInto = (cardId: string, incoming: Comment[]) =>
    setState((current) =>
      current
        ? {
            ...current,
            comments: {
              ...current.comments,
              [cardId]: mergeComments(current.comments?.[cardId] ?? [], incoming),
            },
          }
        : current,
    );

  return {
    onCommentsLoaded: (cardId: string, list: Comment[]) => mergeInto(cardId, list),
    onCommentAdded: (cardId: string, comment: Comment) => mergeInto(cardId, [comment]),
    onCommentDeleted: (cardId: string, commentId: string) =>
      setState((current) =>
        current
          ? {
              ...current,
              comments: {
                ...current.comments,
                [cardId]: (current.comments?.[cardId] ?? []).filter((item) => item.id !== commentId),
              },
            }
          : current,
      ),
  };
}
