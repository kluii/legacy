import { Link } from 'react-router-dom';
import { PageShell } from '../../components/PageShell';
import { t, useT } from '../../lib/i18n';
import { contactEmail } from './meta';

const DOCUMENTS = [
  { id: 'mentions', to: '/legal/mentions-legales' },
  { id: 'privacy', to: '/legal/confidentialite' },
  { id: 'cgu', to: '/legal/cgu' },
] as const;

export function LegalIndex() {
  useT();

  return (
    <PageShell>
      <div className="mx-auto flex w-full max-w-[68ch] flex-col gap-10">
        <header className="flex flex-col gap-4">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {t('legal.index.title')}
          </h1>
          <p className="text-base leading-relaxed text-ash">{t('legal.index.intro')}</p>
        </header>

        <nav className="flex flex-col gap-4" aria-labelledby="legal-documents">
          <h2 id="legal-documents" className="text-lg font-semibold tracking-tight text-foreground">
            {t('legal.index.docs_title')}
          </h2>
          <ul className="flex flex-col gap-5">
            {DOCUMENTS.map((document) => (
              <li key={document.id}>
                <Link to={document.to} className="group flex flex-col gap-1">
                  <span className="text-base font-medium text-foreground underline-offset-4 group-hover:underline">
                    {t(`legal.${document.id}.title`)}
                  </span>
                  <span className="text-sm leading-relaxed text-ash">
                    {t(`legal.${document.id}.summary`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <section className="flex flex-col gap-2" aria-labelledby="legal-contact">
          <h2 id="legal-contact" className="text-lg font-semibold tracking-tight text-foreground">
            {t('legal.contact.title')}
          </h2>
          <p className="text-base leading-relaxed text-ash">
            {contactEmail
              ? t('legal.contact.with_email', { contact_email: contactEmail })
              : t('legal.contact.without_email')}
          </p>
          {!contactEmail && (
            <p className="text-sm leading-relaxed text-mist">{t('legal.contact.configure_note')}</p>
          )}
        </section>
      </div>
    </PageShell>
  );
}
