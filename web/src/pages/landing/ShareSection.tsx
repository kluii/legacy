import { Check } from 'lucide-react';
import { useT } from '../../lib/i18n';
import { Reveal } from './Reveal';
import { AsciiShot } from './AsciiShot';

export function ShareSection() {
  const t = useT();
  const facts = [t('landing.share_fact_link'), t('landing.share_fact_account'), t('landing.share_fact_live')];

  return (
    <section className="kl-section kl-solid" aria-labelledby="kl-share-title">
      <div className="kl-wrap kl-split">
        <Reveal className="kl-copy">
          <h2 id="kl-share-title" className="kl-h2">
            {t('landing.share_title')}
          </h2>
          <p className="kl-body">{t('landing.share_body')}</p>
          <ul className="kl-facts">
            {facts.map((fact) => (
              <li key={fact}>
                <Check size={16} strokeWidth={1.8} aria-hidden="true" />
                {fact}
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal className="kl-visual" delay={100}>
          <AsciiShot
            src="/screenshots/boards.png"
            alt={t('landing.boards_shot_alt')}
            width={1248}
            height={560}
            caption={t('landing.boards_shot_caption')}
          />
        </Reveal>
      </div>
    </section>
  );
}
