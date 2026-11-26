/**
 * Board page notices: connection failure (dismissable onboarding warning),
 * stale stream banner, archived banner with the honest purge countdown, and the
 * one-shot import summary. Pure presentation — the page supplies the data.
 */
import { X } from 'lucide-react';
import type { BoardState } from '../../api/types';
import type { ImportReportState } from './ImportBoardDialog';
import { Button } from '../ui/button';
import { purgeCountdown } from '../../lib/purge';
import { useT } from '../../lib/i18n';
import { cn } from '../../lib/utils';

export function BoardNotices({
  state,
  connectionError,
  dismissConnectionError,
  stale,
  actionError,
  importReport,
}: {
  state: BoardState;
  connectionError: string | null;
  dismissConnectionError: () => void;
  stale: boolean;
  actionError: string | null;
  importReport: ImportReportState | undefined;
}) {
  const t = useT();
  const purge = purgeCountdown(state.archived_at);

  return (
    <>
      {connectionError && (
        <div
          data-testid="connect-error"
          role="alert"
          className="flex items-start gap-2 rounded-md border border-indigo/40 bg-surface px-3 py-2"
        >
          <p className="flex-1 font-mono text-[11px] leading-relaxed text-ash">{connectionError}</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('common.close')}
            onClick={dismissConnectionError}
          >
            <X className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}

      {stale && (
        <p
          data-testid="stale-banner"
          role="status"
          className="rounded-md border border-indigo/40 bg-surface px-3 py-2 font-mono text-[11px] text-indigo"
        >
          {t('board.live_stale')}
        </p>
      )}

      {state.archived && (
        <div className="rounded-lg border border-border bg-surface p-4">
          <p className="text-sm font-medium">{t('board.archived_banner')}</p>
          <p className="text-xs text-ash">{t('board.archived_banner_hint')}</p>
          {purge && (
            <p
              data-testid="purge-countdown"
              className={cn('mt-1 font-mono text-[11px]', purge.urgent ? 'text-indigo' : 'text-mist')}
            >
              {purge.days <= 0 ? t('board.purge_today') : t('board.purge_in_days', { days: purge.days })}
            </p>
          )}
        </div>
      )}

      {actionError && (
        <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
          {actionError}
        </p>
      )}

      {importReport && (
        <div
          data-testid="import-summary"
          className="flex flex-col gap-1 rounded-md border border-indigo/40 bg-surface px-3 py-2"
        >
          <p className="font-mono text-[11px] text-indigo">
            {t('boards.import_ok', { ...importReport.imported })}
          </p>
          {importReport.losses.length > 0 && (
            <ul className="max-h-32 overflow-y-auto font-mono text-[11px] text-ash">
              {importReport.losses.map((loss, index) => (
                <li key={`${loss.item}-${index}`}>
                  {loss.item} — {loss.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
