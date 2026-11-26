/**
 * Digest preferences card (Account page). Owns its own state: fetch on mount,
 * optimistic patch with rollback, webhook save/clear, test delivery.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import type { DigestPref, DigestTestResult } from '../../api/types';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Input, Label } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useAsciiFrames } from '../../lib/ascii-loaders';
import { t } from '../../lib/i18n';

export function DigestCard() {
  const navigate = useNavigate();
  const spinFrame = useAsciiFrames(['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']);
  const [digest, setDigest] = useState<DigestPref | null>(null);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [digestPending, setDigestPending] = useState(false);
  const [webhookDraft, setWebhookDraft] = useState('');
  const [testResult, setTestResult] = useState<DigestTestResult | null>(null);

  const load = useCallback(async () => {
    try {
      const pref = await api.getDigest();
      setDigest(pref);
      setWebhookDraft(pref.webhook_url ?? '');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        navigate(`/auth?return=${encodeURIComponent('/account')}`);
        return;
      }
      setDigestError(cause instanceof ApiError ? cause.hint : t('common.error'));
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patchDigest(input: Parameters<typeof api.patchDigest>[0]) {
    if (!digest) return;
    const previous = digest;
    setDigest({ ...digest, ...input });
    setDigestError(null);
    setDigestPending(true);
    try {
      const saved = await api.patchDigest(input);
      setDigest(saved);
      setWebhookDraft(saved.webhook_url ?? '');
    } catch (cause) {
      setDigest(previous);
      setDigestError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setDigestPending(false);
    }
  }

  function saveWebhook(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void patchDigest({ webhook_url: webhookDraft.trim() });
  }

  function clearWebhook() {
    if (!globalThis.confirm?.(t('account.digest.clear_confirm'))) return;
    void patchDigest({ webhook_url: null });
  }

  async function sendTestDigest() {
    setDigestError(null);
    setTestResult(null);
    setDigestPending(true);
    try {
      setTestResult(await api.testDigest());
    } catch (cause) {
      setDigestError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setDigestPending(false);
    }
  }

  const delivered =
    testResult && testResult.delivered.length > 0
      ? t('account.digest.test_delivered', { channels: testResult.delivered.join(', ') })
      : null;
  const deliveryErrors = testResult?.errors
    ? Array.isArray(testResult.errors)
      ? testResult.errors.join(' ')
      : testResult.errors
    : null;

  return (
    <Card data-testid="digest-card">
      <CardHeader>
        <CardTitle className="text-[13px] font-medium text-ash">{t('account.digest.title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-ash">{t('account.digest.hint')}</p>
        {!digest ? (
          <p className="font-mono text-[11px] text-ash">{t('common.loading')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={digest.enabled}
                  data-testid="digest-enabled"
                  checked={digest.enabled}
                  disabled={digestPending}
                  onChange={(event) => void patchDigest({ enabled: event.target.checked })}
                  className="size-4 accent-indigo"
                />
                <span>{t('account.digest.enabled')}</span>
              </label>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="digest-hour">{t('account.digest.hour')}</Label>
                <Select
                  value={String(digest.hour)}
                  onValueChange={(next) => void patchDigest({ hour: Number(next) })}
                  disabled={digestPending}
                >
                  <SelectTrigger
                    id="digest-hour"
                    data-testid="digest-hour"
                    className="h-10 w-24 font-mono text-sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 24 }, (_, hour) => (
                      <SelectItem key={hour} value={String(hour)}>
                        {`${String(hour).padStart(2, '0')}:00`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ash">
              <span data-testid="digest-last-sent">
                {digest.last_digest_at
                  ? t('account.digest.last_sent', {
                      date: new Date(digest.last_digest_at).toLocaleString(),
                    })
                  : t('account.digest.never_sent')}
              </span>
              <span
                data-testid="digest-email-chip"
                className="rounded border border-border bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-ash"
              >
                {digest.email_ready
                  ? t('account.digest.email_ready')
                  : t('account.digest.email_not_configured')}
              </span>
            </div>

            <form onSubmit={saveWebhook} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Label htmlFor="digest-webhook">{t('account.digest.webhook')}</Label>
                  <Input
                    id="digest-webhook"
                    data-testid="digest-webhook"
                    type="url"
                    value={webhookDraft}
                    onChange={(event) => setWebhookDraft(event.target.value)}
                    placeholder={t('account.digest.webhook_placeholder')}
                  />
                </div>
                <Button type="submit" disabled={digestPending}>
                  {t('common.save')}
                </Button>
                {digest.webhook_url && (
                  <Button type="button" variant="ghost" disabled={digestPending} onClick={clearWebhook}>
                    {t('account.digest.clear')}
                  </Button>
                )}
              </div>
              <p className="font-mono text-[11px] text-mist">{t('account.digest.webhook_hint')}</p>
            </form>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={digestPending}
                onClick={() => void sendTestDigest()}
              >
                {digestPending ? (
                  <span aria-hidden="true" className="tabular-nums">
                    {spinFrame}…
                  </span>
                ) : (
                  t('account.digest.send_test')
                )}
              </Button>
              {testResult && (
                <p role="status" data-testid="digest-test-status" className="font-mono text-[11px] text-ash">
                  {delivered ?? (deliveryErrors ? null : t('account.digest.test_no_delivery'))}
                  {deliveryErrors && <span className="ml-2">{deliveryErrors}</span>}
                </p>
              )}
            </div>

            {digestError && (
              <p role="alert" className="text-xs text-ash">
                {digestError}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
