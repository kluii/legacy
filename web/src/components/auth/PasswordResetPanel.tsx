/**
 * Self-service password reset panel (Phase 4), two shapes on the Auth page:
 *  - request: enter the account email → always the same "check your inbox" answer
 *  - confirm (?reset=<token> in the URL): choose a new password → success invalidates
 *    every existing session (a stolen one included), the user signs in fresh.
 */
import { useState } from 'react';
import { ApiError, api } from '../../api/client';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';
import { t } from '../../lib/i18n';

export function PasswordResetPanel({
  token,
  onDone,
  onCancel,
}: {
  /** Present when the user arrived via an emailed link (/auth?reset=…). */
  token: string | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api.requestPasswordReset(email.trim());
      setSent(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  async function submitConfirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api.confirmPasswordReset(token!, password);
      onDone();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
      setPending(false);
    }
  }

  if (token) {
    return (
      <form className="mt-4 flex flex-col gap-4" onSubmit={submitConfirm}>
        <h2 className="text-[15px] font-medium text-foreground">{t('auth.reset_title')}</h2>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reset-password">{t('auth.reset_new_password')}</Label>
          <Input
            id="reset-password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={8}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {t('auth.reset_confirm_submit')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('auth.reset_back_login')}
        </Button>
      </form>
    );
  }

  if (sent) {
    return (
      <div className="mt-4 flex flex-col gap-4">
        <p role="status" className="rounded-md border border-border-muted p-2 text-sm text-ash">
          {t('auth.reset_sent')}
        </p>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('auth.reset_back_login')}
        </Button>
      </div>
    );
  }

  return (
    <form className="mt-4 flex flex-col gap-4" onSubmit={submitRequest}>
      <p className="text-sm text-ash">{t('auth.reset_email_hint')}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-email">{t('auth.email')}</Label>
        <Input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
      </div>
      {error && (
        <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {t('auth.reset_submit')}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        {t('auth.reset_back_login')}
      </Button>
    </form>
  );
}
