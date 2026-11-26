import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { BoardKey, ShareMode } from '../../api/types';
import { useCopy } from '../../hooks/useCopy';
import { getLocale, useT } from '../../lib/i18n';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

function relativeTime(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now();
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000_000],
    ['month', 2_592_000_000],
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000],
  ];
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
  for (const [unit, size] of units) {
    if (Math.abs(diff) >= size) return format.format(Math.round(diff / size), unit);
  }
  return format.format(Math.round(diff / 1000), 'second');
}

export function AgentKeysCard({ boardId }: { boardId: string }) {
  const t = useT();
  const { copied, copy } = useCopy();
  const [keys, setKeys] = useState<BoardKey[] | null>(null);
  const [level, setLevel] = useState<ShareMode>('ro');
  const [label, setLabel] = useState('');
  const [ttl, setTtl] = useState('never');
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    try {
      setKeys(await api.listBoardKeys(boardId));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }, [boardId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await api.createBoardKey(boardId, {
        level,
        ...(label.trim() ? { label: label.trim() } : {}),
        ...(ttl === 'never' ? {} : { expires_in_days: Number(ttl) }),
      });
      setIssued(result.key);
      setLabel('');
      setTtl('never');
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function revoke(key: BoardKey) {
    if (!globalThis.confirm?.(t('settings.agent_key_revoke_confirm'))) return;
    try {
      await api.revokeBoardKey(boardId, key.id);
      setKeys((current) => current?.filter((item) => item.id !== key.id) ?? null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[13px] font-medium text-ash">{t('settings.agent_keys')}</h2>
        <p className="text-xs text-ash">{t('settings.agent_keys_hint')}</p>
        <p className="font-mono text-[11px] text-mist">{t('settings.agent_key_rest_only')}</p>
      </div>

      {issued && (
        <div
          data-testid="agent-key-revealed"
          className="flex flex-col gap-1 rounded-md border border-border bg-canvas p-3"
        >
          <span className="font-mono text-[11px] text-ash">{t('settings.agent_key_created_once')}</span>
          <code className="break-all font-mono text-[13px] text-foreground">{issued}</code>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void copy(issued)}>
              {copied ? t('common.copied') : t('common.copy')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setIssued(null)}>
              {t('settings.agent_key_dismiss')}
            </Button>
          </div>
        </div>
      )}

      {keys === null ? (
        <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
      ) : keys.length === 0 ? (
        <p className="text-sm text-ash">{t('settings.agent_key_none')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[13px] text-ash">
              <tr>
                <th className="py-2 pr-3 font-normal">{t('settings.agent_key_label')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.agent_key_access')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.agent_key_created')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.agent_key_last_used')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.agent_key_expires')}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr
                  key={key.id}
                  className="border-t border-border-soft transition-colors hover:bg-surface-2/60"
                >
                  <td className="py-2 pr-3">
                    <span className="flex flex-wrap items-center gap-2 text-foreground">
                      {key.label ?? t('settings.agent_key_untitled')}
                      <span className="font-mono text-[11px] text-ash">{`••••${key.last4}`}</span>
                      {key.revoked_at && (
                        <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash">
                          {t('settings.agent_key_revoked')}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    <span className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] uppercase text-ash">
                      {key.level}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs text-ash">
                    {new Date(key.created_at).toLocaleDateString()}
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs text-ash">
                    {key.last_used_at ? relativeTime(key.last_used_at) : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs text-ash">
                    {key.expires_at ? new Date(key.expires_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="py-2 text-right">
                    {!key.revoked_at && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => void revoke(key)}>
                        {t('settings.agent_key_revoke')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="agent-key-level">{t('settings.agent_key_access')}</Label>
          <Select value={level} onValueChange={(next) => setLevel(next as ShareMode)}>
            <SelectTrigger id="agent-key-level" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ro">{t('settings.ro')}</SelectItem>
              <SelectItem value="rw">{t('settings.rw')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1.5">
          <Label htmlFor="agent-key-label">{t('settings.agent_key_label')}</Label>
          <Input
            id="agent-key-label"
            value={label}
            maxLength={64}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="agent-key-ttl">{t('settings.agent_key_expiry')}</Label>
          <Select value={ttl} onValueChange={setTtl}>
            <SelectTrigger id="agent-key-ttl" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="never">{t('settings.agent_key_no_expiry')}</SelectItem>
              <SelectItem value="7">{t('settings.agent_key_days', { days: 7 })}</SelectItem>
              <SelectItem value="14">{t('settings.agent_key_days', { days: 14 })}</SelectItem>
              <SelectItem value="30">{t('settings.agent_key_days', { days: 30 })}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={pending}>
          {t('settings.agent_key_create')}
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
