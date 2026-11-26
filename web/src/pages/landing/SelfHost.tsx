import { Check, Server } from 'lucide-react';
import { useT } from '../../lib/i18n';
import { Reveal } from './Reveal';

const compose = 'git clone https://git.wyligr.fr/WyliGr/klui.git && docker compose up -d --build';

export function SelfHost() {
  const t = useT();
  const facts = [t('landing.host_fact_mit'), t('landing.host_fact_pg'), t('landing.host_fact_compose')];

  return (
    <section className="kl-section kl-solid" id="kl-host" aria-labelledby="kl-host-title">
      <div className="kl-wrap kl-split kl-split--visual-first">
        <Reveal className="kl-copy">
          <h2 id="kl-host-title" className="kl-h2">
            {t('landing.host_title')}
          </h2>
          <p className="kl-body">{t('landing.host_body')}</p>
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
          <div className="kl-host-card" data-ui role="group" aria-label={t('landing.host_terminal')}>
            <div className="kl-code-head">
              <span className="kl-card-title">
                <Server size={16} strokeWidth={1.5} aria-hidden="true" />
                {t('landing.host_terminal')}
              </span>
              <span className="kl-pill">{t('landing.host_docker_tag')}</span>
            </div>
            <pre className="kl-code-block kl-code-block--wrap">
              <code>
                <span className="kl-code-prompt" aria-hidden="true">
                  ${' '}
                </span>
                {compose}
              </code>
            </pre>
            <div className="kl-host-output">
              <span className="kl-code-dim">#</span> http://localhost:8080
            </div>
            <p className="kl-ui-note">{t('landing.host_note')}</p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
