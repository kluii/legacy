import { Link } from 'react-router-dom';
import { useT } from '../../lib/i18n';
import { Reveal } from './Reveal';

export function FinalCta() {
  const t = useT();

  return (
    <section className="kl-section kl-grid-bg kl-final" aria-labelledby="kl-close-title">
      <div className="kl-wrap">
        <Reveal className="kl-final-card">
          <div className="kl-final-copy">
            <h2 id="kl-close-title" className="kl-h2">
              {t('landing.close_title')}
            </h2>
            <p className="kl-body">{t('landing.close_body')}</p>
          </div>
          <div className="kl-final-actions">
            <Link to="/auth?mode=signup" className="kl-btn kl-btn--primary">
              {t('landing.hero_cta_primary')}
            </Link>
            <a href="#kl-join" className="kl-btn kl-btn--ghost">
              {t('landing.close_link')}
            </a>
            <p className="kl-ui-note">{t('landing.close_note')}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
