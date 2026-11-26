import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { PageShell } from '../components/PageShell';
import { useT } from '../lib/i18n';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import { AgentSection } from './landing/AgentSection';
import { FinalCta } from './landing/FinalCta';
import { JoinBoardForm } from './landing/JoinBoardForm';
import { AsciiShot } from './landing/AsciiShot';
import { LandingNav } from './landing/LandingNav';
import { LifecycleSection } from './landing/LifecycleSection';
import { SelfHost } from './landing/SelfHost';
import { ShareSection } from './landing/ShareSection';
import { StatsRow } from './landing/StatsRow';
import './landing/landing.css';

export function Landing() {
  const t = useT();
  const [instanceName, setInstanceName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .instanceName()
      .then((info) => {
        if (active) setInstanceName(info.name);
      })
      .catch(() => {
        // Public metadata is optional: keep the product-name fallback.
      });
    return () => {
      active = false;
    };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.classList.add('klui-js');
    return () => document.documentElement.classList.remove('klui-js');
  }, []);

  const displayName = instanceName ?? t('landing.heading');

  return (
    <PageShell wide>
      <div className="kl">
        <LandingNav displayName={displayName} />

        <section id="hero" className="kl-hero kl-grid-bg" aria-labelledby="kl-hero-title">
          <div className="kl-wrap kl-hero-grid">
            <div className="kl-hero-copy">
              <h1
                id="kl-hero-title"
                className="kl-display kl-load"
                style={{ '--kl-delay': '0ms' } as CSSProperties}
                aria-label={displayName}
                aria-describedby="kl-hero-sub"
              >
                {t('landing.hero_title')}
              </h1>
              <p
                id="kl-hero-sub"
                className="kl-hero-sub kl-load"
                style={{ '--kl-delay': '80ms' } as CSSProperties}
              >
                {t('landing.hero_sub')}
              </p>
              <div className="kl-actions kl-load" style={{ '--kl-delay': '160ms' } as CSSProperties}>
                <Link to="/auth?mode=signup" className="kl-btn kl-btn--primary">
                  {t('landing.hero_cta_primary')}
                </Link>
                <a href="#kl-join" className="kl-btn kl-btn--ghost">
                  {t('landing.hero_cta_secondary')}
                </a>
              </div>
              <div
                id="kl-join"
                className="kl-join-wrap kl-load"
                style={{ '--kl-delay': '240ms' } as CSSProperties}
              >
                <JoinBoardForm />
              </div>
            </div>

            <figure className="kl-hero-visual kl-load" style={{ '--kl-delay': '140ms' } as CSSProperties}>
              <AsciiShot
                src="/screenshots/board.png"
                alt={t('landing.board_shot_alt')}
                width={1400}
                height={828}
                caption={t('landing.board_shot_caption')}
              />
            </figure>
          </div>
        </section>

        <StatsRow />
        <ShareSection />
        <LifecycleSection />
        <AgentSection />
        <SelfHost />
        <FinalCta />
      </div>
    </PageShell>
  );
}
