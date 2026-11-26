import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { BoardWebhook } from '../../api/types';
import { useT } from '../../lib/i18n';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';

function statusChip(status: number | null): string | null {
  if (status === null) return null;
  if (status === 0) return 'unreachable';
  if (status >= 200 && status < 300) return 'ok';
  return String(status);
}

export function WebhookCard({ boardId }: { boardId: string }) {
  const t = useT();
  const [webhook, setWebhook] = useState<BoardWebhook | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    try {
      const view = await api.getBoardWebhook(boardId);
      setWebhook('webhook' in view ? view.webhook : view);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setLoaded(true);
    }
  }, [boardId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const saved = await api.setBoardWebhook(boardId, url.trim());
      setWebhook(saved);
      setUrl(saved.url);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!globalThis.confirm?.(t('settings.webhook_remove_confirm'))) return;
    setPending(true);
    setError(null);
    try {
      await api.deleteBoardWebhook(boardId);
      setWebhook(null);
      setUrl('');
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  const chip = webhook ? statusChip(webhook.last_status) : null;
  const chipLabel =
    chip === 'ok'
      ? t('settings.webhook_status_ok')
      : chip === 'unreachable'
        ? t('settings.webhook_status_unreachable')
        : chip;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] font-medium text-ash">{t('settings.webhook')}</h2>
        <p className="text-xs text-ash">{t('settings.webhook_hint')}</p>
      </div>

      {!loaded ? (
        <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
      ) : webhook === null || editing ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor="settings-webhook-url">{t('settings.webhook_url')}</Label>
            <Input
              id="settings-webhook-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder={t('settings.webhook_placeholder')}
              required
            />
          </div>
          <Button type="submit" disabled={pending}>
            {t('common.save')}
          </Button>
        </form>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-webhook-current">{t('settings.webhook_url')}</Label>
            <Input id="settings-webhook-current" readOnly value={webhook.url} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] text-mist">
              {webhook.last_delivery_at
                ? t('settings.webhook_last_delivery', {
                    date: new Date(webhook.last_delivery_at).toLocaleString(),
                  })
                : t('settings.webhook_never_delivered')}
            </span>
            {chipLabel && (
              <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash">
                {chipLabel}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setUrl(webhook.url);
                setEditing(true);
              }}
            >
              {t('settings.webhook_replace')}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void remove()}>
              {t('settings.webhook_remove')}
            </Button>
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-xs text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
