import type { ReactNode } from 'react';
import { PageShell } from '../../components/PageShell';
import { useT } from '../../lib/i18n';

export type LegalTocItem = { id: string; label: string };

export function LegalPage({
  title,
  intro,
  toc,
  children,
}: {
  title: string;
  intro: string;
  toc: LegalTocItem[];
  children: ReactNode;
}) {
  const t = useT();

  return (
    <PageShell>
      <article className="mx-auto grid w-full max-w-[1120px] gap-10 lg:grid-cols-[minmax(0,1fr)_14rem] lg:items-start">
        <div className="mx-auto flex w-full max-w-[60ch] flex-col gap-10 lg:mx-0 lg:max-w-none">
          <header className="flex max-w-[60ch] flex-col gap-4">
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-6xl">{title}</h1>
            <p className="text-lg leading-relaxed text-ash">{intro}</p>
          </header>
          <div className="flex max-w-[60ch] flex-col gap-8">{children}</div>
        </div>
        <nav
          aria-label={t('legal.common.contents')}
          className="hidden flex-col gap-3 lg:sticky lg:top-24 lg:flex lg:justify-self-end lg:text-right"
        >
          <p className="text-sm font-medium text-foreground">{t('legal.common.contents')}</p>
          <ul className="flex flex-col gap-2 text-sm text-ash">
            {toc.map((item) => (
              <li key={item.id}>
                <a href={`#${item.id}`} className="underline-offset-4 hover:text-foreground hover:underline">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </article>
    </PageShell>
  );
}

export function LegalSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      <div className="flex flex-col gap-3 text-base leading-relaxed text-ash">{children}</div>
    </section>
  );
}
