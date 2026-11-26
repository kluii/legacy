import { Link } from 'react-router-dom';
import { t, useLocale } from '../lib/i18n';

/**
 * Mandatory footer on EVERY page (docs/01 §7 / Global Constraints / Will's standing rule):
 * `Made with <3 by Wyliam` → https://wyliam.dev
 * The credit keeps its exact literal in both locales (brand credit line).
 */
export function Footer() {
  useLocale();
  return (
    <footer className="border-t border-border-soft py-5 text-center text-sm text-ash">
      <div className="flex flex-col items-center gap-2">
        <a
          href="https://wyliam.dev"
          className="underline-offset-4 hover:text-foreground hover:underline"
          data-testid="footer-credit"
        >
          {t('footer.made_with')}
        </a>
        <nav
          aria-label={t('footer.legal_label')}
          className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-mono text-[11px] text-ash"
        >
          <Link
            to="/legal/mentions-legales"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            {t('footer.legal_mentions')}
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            to="/legal/confidentialite"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            {t('footer.legal_privacy')}
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/legal/cgu" className="underline-offset-4 hover:text-foreground hover:underline">
            {t('footer.legal_tos')}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
