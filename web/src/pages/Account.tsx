/**
 * Account page: profile, the account API key (reveal once), daily digest prefs
 * (components/account/DigestCard.tsx) and agent onboarding
 * (components/account/AgentSetupCard.tsx).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { Me } from '../api/types';
import { AgentSetupCard } from '../components/account/AgentSetupCard';
import { DigestCard } from '../components/account/DigestCard';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { useCopy } from '../hooks/useCopy';
import { t } from '../lib/i18n';

export function Account() {
  const navigate = useNavigate();
  const location = useLocation();
  const [me, setMe] = useState<Me | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { copied, copy } = useCopy();

  const load = useCallback(async () => {
    try {
      setMe(await api.me());
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        navigate(`/auth?return=${encodeURIComponent(location.pathname + location.search)}`);
        return;
      }
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }, [navigate, location.pathname, location.search]);

  useEffect(() => {
    void load();
  }, [load]);

  const baseUrl = globalThis.location?.origin ?? 'http://localhost';

  async function regenerate() {
    if (me?.key && !globalThis.confirm?.(t('account.regenerate_confirm'))) return;
    try {
      const result = await api.regenerateKey();
      setRevealed(result.key);
      setMe((current) =>
        current
          ? { ...current, key: { last4: result.key.slice(-4), created_at: new Date().toISOString() } }
          : current,
      );
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  async function revoke() {
    if (!globalThis.confirm?.(t('account.revoke_confirm'))) return;
    try {
      await api.revokeKey();
      setRevealed(null);
      setMe((current) => (current ? { ...current, key: null } : current));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }

  return (
    <PageShell>
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('account.title')}</h1>
        {error && (
          <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
            {error}
          </p>
        )}
        {!me && !error && <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>}

        {me && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-[13px] font-medium text-ash">{t('account.profile')}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-[13px] text-ash">{t('account.username')}</div>
                  <div>{me.username}</div>
                </div>
                <div>
                  <div className="text-[13px] text-ash">{t('account.email')}</div>
                  <div>{me.email ?? t('common.none')}</div>
                </div>
                <div>
                  <div className="text-[13px] text-ash">{t('account.admin')}</div>
                  <div>
                    {me.is_instance_admin ? t('account.yes') : t('account.no')}
                    {me.is_instance_admin && (
                      <Link to="/admin" className="ml-2 text-indigo underline-offset-4 hover:underline">
                        {t('nav.admin')}
                      </Link>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-[13px] font-medium text-ash">{t('account.api_key')}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <p className="text-sm text-ash">{t('account.api_key_hint')}</p>
                {me.key ? (
                  <p className="text-sm">
                    {t('account.key_last4', { last4: me.key.last4 })}{' '}
                    <span className="text-ash">
                      {t('account.key_created', { date: new Date(me.key.created_at).toLocaleDateString() })}
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-ash">{t('account.key_none')}</p>
                )}
                {revealed && (
                  <div
                    data-testid="revealed-key"
                    className="flex flex-col gap-1 rounded-md border border-border bg-canvas p-3"
                  >
                    <span className="font-mono text-[11px] text-ash">{t('account.key_revealed')}</span>
                    <code className="break-all font-mono text-[13px] text-foreground">{revealed}</code>
                    <span className="text-xs text-ash">{t('account.key_reveal_warning')}</span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void regenerate()}>
                    {me.key ? t('account.regenerate_key') : t('account.generate_key')}
                  </Button>
                  {me.key && (
                    <Button type="button" variant="ghost" onClick={() => void revoke()}>
                      {t('account.revoke_key')}
                    </Button>
                  )}
                  {revealed && (
                    <Button type="button" variant="outline" onClick={() => void copy(revealed)}>
                      {copied ? t('common.copied') : t('common.copy')}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <DigestCard />

            <AgentSetupCard baseUrl={baseUrl} accountKey={revealed} />
          </>
        )}
      </div>
    </PageShell>
  );
}
