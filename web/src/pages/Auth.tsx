import { useEffect, useState } from 'react';
import { Github } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import { PasswordResetPanel } from '../components/auth/PasswordResetPanel';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/input';
import { t } from '../lib/i18n';
import { AsciiSpinner } from '../lib/ascii-loaders';

/** Sign up / Sign in (docs/01 §5.2), cookie session, GitHub button iff configured. */
export function Auth() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = params.get('return');
  const destination =
    returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/boards';
  // A 401 bounce means the visitor had a session before: default to the sign-in
  // tab rather than asking a returning user for email + password again.
  const [mode, setMode] = useState<'signup' | 'login'>(
    params.get('mode') === 'login' || params.get('return') ? 'login' : 'signup',
  );
  const [sessionPending, setSessionPending] = useState(true);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [github, setGithub] = useState(false);
  const resetToken = params.get('reset');
  const [resetOpen, setResetOpen] = useState(resetToken !== null);

  useEffect(() => {
    let alive = true;
    api
      .githubEnabled()
      .then((enabled) => {
        if (alive) setGithub(enabled);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Already holding a cookie session? Skip the form entirely (docs/01 §5.2):
  // sign-in/up always lands on `destination`, so an authenticated visit bounces there.
  // While the check is pending the form stays hidden — rendering it early produced
  // a half-second login flash when an already-signed-in user hit "Create board".
  // Already holding a cookie session? Skip the form entirely (docs/01 §5.2).
  // Exception: a ?reset= link means the visitor deliberately wants the reset
  // form — even logged-in (e.g. password rotation), so never bounce it.
  useEffect(() => {
    if (resetToken) {
      setSessionPending(false);
      return;
    }
    let alive = true;
    api
      .me()
      .then(() => {
        if (alive) navigate(destination);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setSessionPending(false);
      });
    return () => {
      alive = false;
    };
  }, [destination, navigate, resetToken]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (mode === 'signup') {
        await api.signup({ username, email, password });
      } else {
        await api.login({ username, password });
      }
      navigate(destination);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.hint : t('common.error'));
    } finally {
      setPending(false);
    }
  }

  if (sessionPending) {
    return (
      <PageShell>
        <p className="py-10 text-center">
          <AsciiSpinner label={t('common.loading')} />
        </p>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="mx-auto flex w-full max-w-[1248px] justify-center py-6 sm:py-10">
        <div className="w-full max-w-md rounded-lg border border-border-soft bg-surface p-6 sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('auth.title')}</h1>

          {resetOpen ? (
            <PasswordResetPanel
              token={resetToken}
              onDone={() => {
                setResetOpen(false);
                setMode('login');
                setError(null);
                navigate('/auth?mode=login', { replace: true });
              }}
              onCancel={() => {
                setResetOpen(false);
                navigate('/auth', { replace: true });
              }}
            />
          ) : (
            <>
              <div
                role="tablist"
                aria-label={t('auth.title')}
                className="mt-6 grid grid-cols-2 gap-1 rounded-md bg-canvas p-1"
              >
                <button
                  type="button"
                  role="tab"
                  id="auth-tab-login"
                  aria-selected={mode === 'login'}
                  aria-controls="auth-panel"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className={
                    mode === 'login'
                      ? 'rounded-sm bg-surface-2 px-3 py-2 text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
                      : 'rounded-sm px-3 py-2 text-sm font-medium text-ash outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50'
                  }
                >
                  {t('auth.tab_login')}
                </button>
                <button
                  type="button"
                  role="tab"
                  id="auth-tab-signup"
                  aria-selected={mode === 'signup'}
                  aria-controls="auth-panel"
                  onClick={() => {
                    setError(null);
                    setMode('signup');
                  }}
                  className={
                    mode === 'signup'
                      ? 'rounded-sm bg-surface-2 px-3 py-2 text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
                      : 'rounded-sm px-3 py-2 text-sm font-medium text-ash outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50'
                  }
                >
                  {t('auth.tab_signup')}
                </button>
              </div>

              <div
                role="tabpanel"
                id="auth-panel"
                aria-labelledby={mode === 'signup' ? 'auth-tab-signup' : 'auth-tab-login'}
              >
                <h2 className="mt-6 text-[15px] font-medium text-foreground">
                  {mode === 'signup' ? t('auth.signup_title') : t('auth.login_title')}
                </h2>

                <form className="mt-4 flex flex-col gap-4" onSubmit={submit}>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="auth-username">{t('auth.username')}</Label>
                    <Input
                      id="auth-username"
                      name="username"
                      autoComplete="username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      required
                      minLength={3}
                      maxLength={32}
                    />
                    {mode === 'signup' && <p className="text-xs text-ash">{t('auth.username_hint')}</p>}
                  </div>
                  {mode === 'signup' && (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="auth-email">{t('auth.email')}</Label>
                      <Input
                        id="auth-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                      />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="auth-password">{t('auth.password')}</Label>
                    <Input
                      id="auth-password"
                      name="password"
                      type="password"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      minLength={8}
                    />
                    {mode === 'signup' && <p className="text-xs text-ash">{t('auth.password_hint')}</p>}
                  </div>
                  {error && (
                    <p role="alert" className="rounded-md border border-border-muted p-2 text-sm text-ash">
                      {error}
                    </p>
                  )}
                  <Button type="submit" disabled={pending}>
                    {mode === 'signup' ? t('auth.submit_signup') : t('auth.submit_login')}
                  </Button>
                </form>

                {github && (
                  <a
                    href={api.githubUrl()}
                    className="mt-4 flex h-10 items-center justify-center gap-2 rounded-md border border-input text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Github className="size-4" aria-hidden="true" />
                    {t('auth.github')}
                  </a>
                )}

                {mode === 'login' && (
                  <p className="mt-4 text-center">
                    <button
                      type="button"
                      onClick={() => setResetOpen(true)}
                      className="text-sm text-indigo underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {t('auth.forgot_link')}
                    </button>
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}
