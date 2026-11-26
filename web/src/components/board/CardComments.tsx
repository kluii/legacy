/**
 * Comment section of the card display modal: load on card open, sorted list,
 * creator-only delete, and a composer kept behind one button — a reading view
 * shows content, not a form, until the reader actually wants to write.
 */
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ApiError, api } from '../../api/client';
import type { Comment } from '../../api/types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { useT } from '../../lib/i18n';

export function CardComments({
  cardId,
  comments,
  creator,
  token,
  readOnly,
  onCommentsLoaded,
  onCommentAdded,
  onCommentDeleted,
}: {
  cardId: string;
  comments: Comment[];
  creator: boolean;
  token: string | null;
  readOnly: boolean;
  onCommentsLoaded: (cardId: string, comments: Comment[]) => void;
  onCommentAdded: (cardId: string, comment: Comment) => void;
  onCommentDeleted: (cardId: string, commentId: string) => void;
}) {
  const t = useT();
  const [composerOpen, setComposerOpen] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [commentLabel, setCommentLabel] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setComposerOpen(false);
    setCommentBody('');
    setCommentLabel('');
    setCommentError(null);
    api
      .listComments(cardId, token)
      .then((list) => {
        if (!cancelled) onCommentsLoaded(cardId, list);
      })
      .catch((cause) => {
        if (!cancelled) setCommentError(cause instanceof ApiError ? cause.hint : t('common.error'));
      });
    return () => {
      cancelled = true;
    };
  }, [cardId, token]);

  async function postComment() {
    if (!commentBody.trim()) return;
    setPending(true);
    setCommentError(null);
    try {
      const created = await api.addComment(
        cardId,
        commentBody.trim(),
        commentLabel.trim() || undefined,
        token,
      );
      onCommentAdded(cardId, created);
      setCommentBody('');
      setCommentLabel('');
    } catch (cause) {
      setCommentError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function removeComment(commentId: string) {
    try {
      await api.deleteComment(commentId, token);
      onCommentDeleted(cardId, commentId);
    } catch (cause) {
      setCommentError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  const orderedComments = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));

  return (
    <section className="flex flex-col gap-2 border-t border-border-soft pt-3" aria-label={t('card.comments')}>
      <h3 className="text-[13px] font-medium text-ash">{t('card.comments')}</h3>
      {orderedComments.length === 0 ? (
        <p className="text-xs text-mist">{t('card.comment_empty')}</p>
      ) : (
        <ol className="flex max-h-64 flex-col gap-2 overflow-y-auto">
          {orderedComments.map((comment) => (
            <li
              key={comment.id}
              data-testid={`comment-${comment.id}`}
              className="flex flex-col gap-1 rounded-md border border-border-soft bg-surface-muted px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-medium text-foreground">{comment.author_label}</span>
                <span className="rounded border border-border px-1 py-0.5 font-mono text-[10px] text-ash">
                  {comment.author_type === 'agent' ? t('card.comment_agent') : t('card.comment_human')}
                </span>
                <time dateTime={comment.created_at} className="ml-auto font-mono text-[10px] text-mist">
                  {comment.created_at.slice(0, 10)}
                </time>
                {creator && (
                  <button
                    type="button"
                    aria-label={t('card.comment_delete')}
                    onClick={() => void removeComment(comment.id)}
                    className="rounded-sm p-0.5 text-mist outline-none hover:text-ash focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ash">
                {comment.body}
              </p>
            </li>
          ))}
        </ol>
      )}
      {!readOnly &&
        (composerOpen ? (
          <div className="flex flex-col gap-2">
            <textarea
              aria-label={t('card.comment_body')}
              value={commentBody}
              onChange={(event) => setCommentBody(event.target.value)}
              placeholder={t('card.comment_placeholder')}
              maxLength={2000}
              rows={3}
              autoFocus
              className="w-full resize-none rounded-md border border-input bg-canvas px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-mist hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
            <div className="flex items-center gap-2">
              <Input
                aria-label={t('card.comment_author_label')}
                value={commentLabel}
                onChange={(event) => setCommentLabel(event.target.value)}
                placeholder={t('card.comment_author_placeholder')}
                maxLength={64}
                className="h-9 min-w-0 flex-1 text-sm"
              />
              <Button
                type="button"
                size="sm"
                disabled={pending || !commentBody.trim()}
                onClick={() => void postComment()}
              >
                {t('card.comment_add')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setComposerOpen(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => setComposerOpen(true)}
          >
            {t('card.comment_open')}
          </Button>
        ))}
      {commentError && (
        <p role="alert" className="text-xs text-ash">
          {commentError}
        </p>
      )}
    </section>
  );
}
