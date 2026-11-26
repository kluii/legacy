/** Purge countdown for archived boards: 30 days after archived_at (frozen server contract). */

export const PURGE_GRACE_MS = 30 * 86_400_000;

export function purgeCountdown(archivedAt: string | null | undefined, now = Date.now()) {
  if (!archivedAt) return null;
  const archived = new Date(archivedAt).getTime();
  if (Number.isNaN(archived)) return null;
  const remaining = archived + PURGE_GRACE_MS - now;
  return { days: Math.max(0, Math.ceil(remaining / 86_400_000)), urgent: remaining < 48 * 3_600_000 };
}
