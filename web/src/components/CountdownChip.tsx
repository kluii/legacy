import { useT } from '../lib/i18n';
import { cn } from '../lib/utils';

export function daysUntil(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - now) / 86_400_000);
}

/** "Archives in 4 days" / "Archives today" (docs/01 §2). */
export function CountdownChip({
  archiveAt,
  className,
}: {
  archiveAt: string | null | undefined;
  className?: string;
}) {
  const t = useT();
  const days = daysUntil(archiveAt);
  if (days === null) return null;
  const label = days <= 0 ? t('boards.archives_today') : t('boards.archives_in', { days });
  return (
    <span
      data-testid="countdown-chip"
      className={cn(
        'inline-flex items-center rounded border border-border bg-surface px-2 py-0.5 font-mono text-xs text-ash',
        className,
      )}
    >
      {label}
    </span>
  );
}
