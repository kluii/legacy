import { useT } from '../../lib/i18n';
import { LegalPage, LegalSection } from './LegalPage';

export function Cgu() {
  const t = useT();

  const toc = [
    { id: 'legal-cgu-purpose', label: t('legal.cgu.purpose_title') },
    { id: 'legal-cgu-access', label: t('legal.cgu.access_title') },
    { id: 'legal-cgu-content', label: t('legal.cgu.content_title') },
    { id: 'legal-cgu-moderation', label: t('legal.cgu.moderation_title') },
    { id: 'legal-cgu-termination', label: t('legal.cgu.termination_title') },
    { id: 'legal-cgu-liability', label: t('legal.cgu.liability_title') },
    { id: 'legal-cgu-operator', label: t('legal.cgu.operator_title') },
    { id: 'legal-cgu-law', label: t('legal.cgu.law_title') },
  ];

  return (
    <LegalPage title={t('legal.cgu.title')} intro={t('legal.cgu.intro')} toc={toc}>
      <p className="text-sm leading-relaxed text-ash">{t('legal.cgu.template_note')}</p>

      <LegalSection id="legal-cgu-purpose" title={t('legal.cgu.purpose_title')}>
        <p>{t('legal.cgu.purpose_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-access" title={t('legal.cgu.access_title')}>
        <p>{t('legal.cgu.access_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-content" title={t('legal.cgu.content_title')}>
        <p>{t('legal.cgu.content_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-moderation" title={t('legal.cgu.moderation_title')}>
        <p>{t('legal.cgu.moderation_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-termination" title={t('legal.cgu.termination_title')}>
        <p>{t('legal.cgu.termination_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-liability" title={t('legal.cgu.liability_title')}>
        <p>{t('legal.cgu.liability_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-operator" title={t('legal.cgu.operator_title')}>
        <p>{t('legal.cgu.operator_body')}</p>
      </LegalSection>

      <LegalSection id="legal-cgu-law" title={t('legal.cgu.law_title')}>
        <p>{t('legal.cgu.law_body')}</p>
      </LegalSection>
    </LegalPage>
  );
}
