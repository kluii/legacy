import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { ShareMode, ShareResponse } from '../../api/types';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';
import { useCopy } from '../../hooks/useCopy';
import { useT } from '../../lib/i18n';

export function ShareCard({
  boardId,
  shareUrl,
  mode,
  onChanged,
}: {
  boardId: string;
  shareUrl?: string;
  /** The REAL server-side mode; undefined while a payload predates round-3 — never guessed client-side. */
  mode?: ShareMode;
  onChanged: (share: ShareResponse) => void;
}) {
  const t = useT();
  const { copied, copy } = useCopy();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function setMode(next: ShareMode) {
    setPending(true);
    setError(null);
    try {
      onChanged(await api.setShare(boardId, { mode: next }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function regenerate() {
    if (!globalThis.confirm?.(t('settings.regenerate_confirm'))) return;
    setPending(true);
    setError(null);
    try {
      onChanged(await api.setShare(boardId, { regenerate: true }));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <h2 className="text-[13px] font-medium text-ash">{t('settings.share')}</h2>
      <p className="text-[13px] text-ash">{t('settings.share_hint')}</p>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="settings-share-url">{t('settings.link')}</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="settings-share-url"
            readOnly
            value={shareUrl ?? ''}
            placeholder={t('boards.no_share_link')}
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            variant="outline"
            disabled={!shareUrl}
            onClick={() => void copy(shareUrl ?? '')}
          >
            {copied ? t('common.copied') : t('common.copy')}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-ash">{t('settings.mode')}</span>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === 'ro' ? 'default' : 'outline'}
            aria-pressed={mode === 'ro'}
            disabled={pending || mode === undefined}
            onClick={() => void setMode('ro')}
          >
            {t('settings.ro')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === 'rw' ? 'default' : 'outline'}
            aria-pressed={mode === 'rw'}
            disabled={pending || mode === undefined}
            onClick={() => void setMode('rw')}
          >
            {t('settings.rw')}
          </Button>
        </div>
        {mode === undefined && (
          <span className="font-mono text-[11px] text-ash">{t('settings.mode_unknown')}</span>
        )}
      </div>

      <div>
        {/* Outline, not ghost: rotating kills every existing link — the weakest
            button on the page was the worst affordance for it. Confirm stays. */}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => void regenerate()}
        >
          {t('settings.regenerate')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
