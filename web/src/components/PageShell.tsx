import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Footer } from './Footer';
import { ThemeMenu } from './ThemeMenu';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { api } from '../api/client';
import type { Me } from '../api/types';
import { applyTheme, getScheme } from '../lib/color-scheme';
import { setLocale, t, useLocale } from '../lib/i18n';
import { cn } from '../lib/utils';

function initials(username: string): string {
  const letters = Array.from(username.trim());
  if (letters.length === 0) return '·';
  if (letters.length === 1) return `${letters[0].toUpperCase()}·`;
  return letters.slice(0, 2).join('').toUpperCase();
}

/**
 * Every page renders through PageShell so the mandatory footer can never be
 * forgotten (docs/01 §7; enforced by the web test suite).
 */
export function PageShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const locale = useLocale();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const landing = pathname === '/';
  // Session-aware header: Sign out replaces Log in / Create board when a cookie
  // session exists (api.logout() was previously unreachable from the UI).
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    applyTheme(getScheme());
  }, []);
  useEffect(() => {
    if (landing) return;
    let alive = true;
    api
      .me()
      .then((user) => {
        if (alive) setMe(user);
      })
      .catch(() => {
        if (alive) setMe(null);
      });
    return () => {
      alive = false;
    };
  }, [landing, pathname]);

  async function signOut() {
    try {
      await api.logout();
    } finally {
      setMe(null);
      navigate('/');
    }
  }

  const returnSuffix = pathname === '/auth' ? '' : `&return=${encodeURIComponent(pathname + search)}`;
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:border-border focus:bg-background focus:px-3 focus:py-2 focus:text-sm"
      >
        {t('a11y.skip')}
      </a>
      {!landing && (
        <header className="py-3">
          <nav
            className={cn(
              'mx-auto flex w-full flex-wrap items-center gap-2 px-4 sm:px-6',
              wide ? 'max-w-[1400px]' : 'max-w-[1248px]',
            )}
            aria-label={t('landing.heading')}
          >
            <Link
              to="/"
              className="mr-2 rounded-md px-1 text-[15px] font-semibold tracking-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t('landing.heading')}
            </Link>
            <Link
              to="/boards"
              className="rounded-full px-3.5 py-2 text-sm font-medium text-ash outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t('nav.boards')}
            </Link>
            <div className="ml-auto flex items-center gap-2">
              <span
                className="flex items-center gap-1 font-mono text-[11px]"
                aria-label={t('a11y.language')}
                role="group"
              >
                <button
                  type="button"
                  aria-pressed={locale === 'en'}
                  className={cn(
                    'rounded-sm px-1.5 py-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                    locale === 'en' ? 'text-foreground' : 'text-mist hover:text-ash',
                  )}
                  onClick={() => setLocale('en')}
                >
                  {t('locale.en')}
                </button>
                <button
                  type="button"
                  aria-pressed={locale === 'fr'}
                  className={cn(
                    'rounded-sm px-1.5 py-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                    locale === 'fr' ? 'text-foreground' : 'text-mist hover:text-ash',
                  )}
                  onClick={() => setLocale('fr')}
                >
                  {t('locale.fr')}
                </button>
              </span>
              <ThemeMenu />
              {me ? (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('nav.account_menu')}
                      className="flex h-7 w-7 items-center justify-center rounded-full border border-border-soft bg-surface-2 font-mono text-[11px] uppercase text-ash outline-none transition-colors hover:border-border-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {initials(me.username)}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[200px] p-1">
                    <Link
                      to="/account"
                      className="flex w-full items-center rounded-sm px-2 py-1.5 font-mono text-[11px] text-ash outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {t('nav.account_settings')}
                    </Link>
                    <div className="my-1 border-t border-border-soft" />
                    <button
                      type="button"
                      onClick={signOut}
                      className="flex w-full items-center rounded-sm px-2 py-1.5 text-left font-mono text-[11px] text-ash outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {t('nav.sign_out')}
                    </button>
                  </PopoverContent>
                </Popover>
              ) : (
                <Link
                  to={`/auth?mode=login${returnSuffix}`}
                  className="rounded-md px-2.5 py-2 text-sm font-medium text-ash outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {t('landing.nav.login')}
                </Link>
              )}
              {!me && (
                <Link
                  to="/auth?mode=signup"
                  className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {t('nav.create_board')}
                </Link>
              )}
            </div>
          </nav>
        </header>
      )}
      <main
        id="main"
        className={cn('mx-auto w-full flex-1 px-4 py-8 sm:px-6', wide ? 'max-w-[1400px]' : 'max-w-[1248px]')}
      >
        {children}
      </main>
      <Footer />
    </div>
  );
}
