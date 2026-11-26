import { useT } from '../../lib/i18n';
import { Reveal } from './Reveal';

export function LifecycleSection() {
  const t = useT();

  return (
    <section className="kl-section kl-life-note" aria-labelledby="kl-life-title">
      <div className="kl-wrap kl-life-note-inner">
        <Reveal>
          <h2 id="kl-life-title" className="kl-h2">
            {t('landing.life_title')}
          </h2>
        </Reveal>
        <Reveal delay={80}>
          <p className="kl-body">{t('landing.life_body')}</p>
          <p className="kl-note">{t('landing.life_note')}</p>
        </Reveal>
      </div>
    </section>
  );
}
