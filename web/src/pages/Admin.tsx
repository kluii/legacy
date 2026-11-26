import { useEffect, useState } from 'react';
import { ApiError, api } from '../api/client';
import type { AdminUser, Me } from '../api/types';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input, Label } from '../components/ui/input';
import { useT } from '../lib/i18n';

export function Admin() {
  const t = useT();
  const [me, setMe] = useState<Me | null>(null);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const profile = await api.me();
        if (!alive) return;
        setMe(profile);
        if (!profile.is_instance_admin) {
          setForbidden(true);
          return;
        }
        setUsers(await api.adminUsers());
      } catch (cause) {
        if (!alive) return;
        if (cause instanceof ApiError && (cause.status === 403 || cause.status === 401)) {
          setForbidden(true);
        } else {
          setError(cause instanceof ApiError ? cause.hint : t('common.error'));
        }
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [t]);

  async function reset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    try {
      await api.adminResetPassword(target.id, password);
      setTarget(null);
      setPassword('');
      setStatus(t('admin.reset_done'));
      setError(null);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <PageShell>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('admin.title')}</h1>
          {users && (
            <p className="font-mono text-xs text-ash">{t('admin.user_count', { count: users.length })}</p>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-ash">
            {error}
          </p>
        )}
        {status && (
          <p role="status" className="text-sm text-ash">
            {status}
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
          <div className="flex flex-col gap-4">
            {forbidden && <p className="text-sm text-ash">{t('admin.forbidden')}</p>}

            {me?.is_instance_admin && users === null && !error && !forbidden && (
              <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
            )}

            {users && (
              <section className="flex flex-col gap-2">
                <h2 className="text-[13px] font-medium text-ash">{t('admin.users')}</h2>
                <div className="overflow-x-auto rounded-lg border border-border-soft bg-surface">
                  <table className="w-full text-left text-sm">
                    <thead className="text-[13px] text-ash">
                      <tr>
                        <th className="px-4 py-3 font-normal">{t('admin.username')}</th>
                        <th className="px-4 py-3 font-normal">{t('admin.email')}</th>
                        <th className="px-4 py-3 font-normal">{t('admin.role')}</th>
                        <th className="px-4 py-3 font-normal">{t('admin.created')}</th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((user) => (
                        <tr
                          key={user.id}
                          className="border-t border-border-soft transition-colors hover:bg-surface-2/60"
                        >
                          <td className="px-4 py-3 font-medium text-foreground">{user.username}</td>
                          <td className="px-4 py-3 text-ash">{user.email ?? t('common.none')}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-xs text-ash">
                              {user.is_instance_admin ? t('admin.role_admin') : t('admin.role_user')}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-ash">
                            {new Date(user.created_at).toISOString().slice(0, 10)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTarget(user);
                                setPassword('');
                              }}
                            >
                              {t('admin.reset_password')}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          {me && (
            <aside className="flex flex-col gap-3">
              <section className="rounded-lg border border-border-soft bg-surface p-5">
                <h2 className="mb-3 text-[13px] font-medium text-ash">{t('account.profile')}</h2>
                <dl className="flex flex-col gap-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ash">{t('account.username')}</dt>
                    <dd className="font-medium text-foreground">{me.username}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ash">{t('account.email')}</dt>
                    <dd className="truncate text-foreground">{me.email ?? t('common.none')}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ash">{t('account.admin')}</dt>
                    <dd className="font-mono text-[11px] text-ash">
                      {me.is_instance_admin ? t('account.yes') : t('account.no')}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="rounded-lg border border-border-soft bg-surface p-5">
                <h2 className="mb-2 text-[13px] font-medium text-ash">{t('admin.title')}</h2>
                <p className="text-xs leading-relaxed text-ash">{t('admin.scope_hint')}</p>
              </section>
            </aside>
          )}
        </div>
      </div>

      <Dialog open={target !== null} onOpenChange={(open) => (!open ? setTarget(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.reset_password')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={reset} className="flex flex-col gap-3">
            <p className="font-mono text-[13px] text-ash">{target?.username}</p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="admin-new-password">{t('admin.new_password')}</Label>
              <Input
                id="admin-new-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setTarget(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">{t('common.confirm')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
