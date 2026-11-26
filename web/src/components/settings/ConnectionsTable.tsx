import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Connection, ShareMode } from '../../api/types';
import { Button } from '../ui/button';
import { useT } from '../../lib/i18n';

export function ConnectionsTable({
  boardId,
  connections,
  onChanged,
}: {
  boardId: string;
  connections: Connection[];
  onChanged: (connections: Connection[]) => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);

  async function setLevel(connection: Connection, level: ShareMode) {
    if (!connection.user_id) return;
    try {
      const updated = await api.setConnectionLevel(boardId, connection.user_id, level);
      onChanged(
        connections.map((item) =>
          item.username === connection.username ? { ...connection, ...updated } : item,
        ),
      );
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  async function revoke(connection: Connection) {
    if (!connection.user_id) return;
    if (!globalThis.confirm?.(t('settings.revoke_confirm'))) return;
    try {
      await api.revokeConnection(boardId, connection.user_id);
      onChanged(connections.filter((item) => item.user_id !== connection.user_id));
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-soft bg-surface p-5">
      <h2 className="text-[13px] font-medium text-ash">{t('settings.connections')}</h2>
      {connections.length === 0 ? (
        <p className="text-sm text-ash">{t('settings.connections_empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[13px] text-ash">
              <tr>
                <th className="py-2 pr-3 font-normal">{t('settings.connection_user')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.connection_level')}</th>
                <th className="py-2 pr-3 font-normal">{t('settings.connection_joined')}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {connections.map((connection) => (
                <tr
                  key={connection.user_id ?? connection.username}
                  className="border-t border-border-soft transition-colors hover:bg-surface-2/60"
                >
                  <td className="py-2 pr-3 font-medium text-foreground">{connection.username}</td>
                  <td className="py-2 pr-3">
                    <select
                      aria-label={t('settings.connection_level')}
                      value={connection.level}
                      disabled={!connection.user_id}
                      title={connection.user_id ? undefined : t('settings.unsupported')}
                      onChange={(event) => void setLevel(connection, event.target.value as ShareMode)}
                      className="h-8 rounded-md border border-input bg-canvas px-2 text-sm text-foreground outline-none transition-colors hover:border-border-hover focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                    >
                      <option value="ro">{t('settings.ro')}</option>
                      <option value="rw">{t('settings.rw')}</option>
                    </select>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs text-ash">
                    {new Date(connection.created_at).toLocaleDateString()}
                  </td>
                  <td className="py-2 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!connection.user_id}
                      title={connection.user_id ? undefined : t('settings.unsupported')}
                      onClick={() => void revoke(connection)}
                    >
                      {t('settings.revoke')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-ash">
          {error}
        </p>
      )}
    </section>
  );
}
