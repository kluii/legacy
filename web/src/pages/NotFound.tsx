import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { PageShell } from '../components/PageShell';
import { useT } from '../lib/i18n';

const STATUS = '404';

export function NotFound() {
  const t = useT();
  // "Boards" is the right exit only when a session exists; anonymous visitors
  // (expired share link) get bounced to /auth by it — send them home instead.
  const [authed, setAuthed] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .me()
      .then(() => {
        if (alive) setAuthed(true);
      })
      .catch(() => {
        if (alive) setAuthed(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <PageShell>
      <div className="app-grid flex min-h-[calc(100dvh-14rem)] flex-col justify-center gap-10 p-6 sm:p-8">
        <p className="font-mono text-[40px] leading-none text-ash" aria-hidden="true">
          {STATUS}
        </p>
        <div className="flex max-w-md flex-col gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('notfound.title')}</h1>
          <p className="text-sm text-ash">{t('notfound.hint')}</p>
          <div className="flex flex-wrap items-center gap-3">
            {authed ? (
              <Link
                to="/boards"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {t('nav.boards')}
              </Link>
            ) : null}
            <Link
              to="/"
              className={
                authed
                  ? 'text-sm text-indigo underline-offset-4 hover:underline'
                  : 'inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50'
              }
            >
              {t('notfound.home')}
            </Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
