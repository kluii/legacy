import { Link } from 'react-router-dom';
import { ThemeMenu } from '../../components/ThemeMenu';
import { setLocale, useLocale, useT } from '../../lib/i18n';

export function LandingNav({ displayName }: { displayName: string }) {
  const t = useT();
  const locale = useLocale();

  return (
    <header className="kl-nav">
      <nav className="kl-wrap kl-nav-inner" aria-label={displayName}>
        <a href="#hero" className="kl-wordmark">
          {displayName}
        </a>
        <div className="kl-nav-links">
          <a href="#kl-product" className="kl-nav-pill">
            {t('landing.nav.product')}
          </a>
          <a href="#kl-agents" className="kl-nav-pill">
            {t('landing.nav.agents')}
          </a>
          <a href="#kl-host" className="kl-nav-pill">
            {t('landing.nav.hosting')}
          </a>
        </div>
        <div className="kl-nav-actions">
          <span className="kl-locale" role="group" aria-label={t('a11y.language')}>
            <button
              type="button"
              aria-pressed={locale === 'en'}
              className={locale === 'en' ? 'is-on' : undefined}
              onClick={() => setLocale('en')}
            >
              {t('locale.en')}
            </button>
            <button
              type="button"
              aria-pressed={locale === 'fr'}
              className={locale === 'fr' ? 'is-on' : undefined}
              onClick={() => setLocale('fr')}
            >
              {t('locale.fr')}
            </button>
          </span>
          <ThemeMenu />
          <Link to="/auth" className="kl-nav-login">
            {t('landing.nav.login')}
          </Link>
          <Link to="/auth?mode=signup" className="kl-btn kl-btn--primary kl-nav-cta">
            <span className="kl-nav-cta-full">{t('landing.nav.create')}</span>
            <span className="kl-nav-cta-short">{t('landing.nav.create_short')}</span>
          </Link>
        </div>
      </nav>
    </header>
  );
}
