import { Check } from 'lucide-react';
import { useT } from '../../lib/i18n';
import { Reveal } from './Reveal';
import { AsciiShot } from './AsciiShot';

export function AgentSection() {
  const t = useT();
  const facts = [t('landing.agent_fact_mcp'), t('landing.agent_fact_openapi'), t('landing.agent_fact_sse')];

  return (
    <section className="kl-section kl-solid" id="kl-agents" aria-labelledby="kl-agent-title">
      <div className="kl-wrap kl-split kl-split--visual-first">
        <Reveal className="kl-visual" delay={100}>
          <AsciiShot
            src="/screenshots/account.png"
            alt={t('landing.account_shot_alt')}
            width={1248}
            height={840}
            caption={t('landing.account_shot_caption')}
          />
        </Reveal>

        <Reveal className="kl-copy">
          <h2 id="kl-agent-title" className="kl-h2">
            {t('landing.agent_title')}
          </h2>
          <p className="kl-body">{t('landing.agent_body')}</p>
          <ul className="kl-facts">
            {facts.map((fact) => (
              <li key={fact}>
                <Check size={16} strokeWidth={1.8} aria-hidden="true" />
                {fact}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
