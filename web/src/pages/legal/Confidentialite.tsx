import { useT } from '../../lib/i18n';
import { LegalPage, LegalSection } from './LegalPage';

const DATA_ITEMS = [
  'legal.privacy.data_username',
  'legal.privacy.data_email',
  'legal.privacy.data_password',
  'legal.privacy.data_content',
  'legal.privacy.data_members',
  'legal.privacy.data_cookie',
] as const;

export function Confidentialite() {
  const t = useT();

  const toc = [
    { id: 'legal-privacy-data', label: t('legal.privacy.data_title') },
    { id: 'legal-privacy-cookies', label: t('legal.privacy.cookies_title') },
    { id: 'legal-privacy-basis', label: t('legal.privacy.basis_title') },
    { id: 'legal-privacy-retention', label: t('legal.privacy.retention_title') },
    { id: 'legal-privacy-rights', label: t('legal.privacy.rights_title') },
    { id: 'legal-privacy-controller', label: t('legal.privacy.controller_title') },
    { id: 'legal-privacy-processors', label: t('legal.privacy.processors_title') },
    { id: 'legal-privacy-security', label: t('legal.privacy.security_title') },
  ];

  return (
    <LegalPage title={t('legal.privacy.title')} intro={t('legal.privacy.intro')} toc={toc}>
      <LegalSection id="legal-privacy-data" title={t('legal.privacy.data_title')}>
        <p>{t('legal.privacy.data_body')}</p>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          {DATA_ITEMS.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </LegalSection>

      <LegalSection id="legal-privacy-cookies" title={t('legal.privacy.cookies_title')}>
        <p>{t('legal.privacy.cookies_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-basis" title={t('legal.privacy.basis_title')}>
        <p>{t('legal.privacy.basis_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-retention" title={t('legal.privacy.retention_title')}>
        <p>{t('legal.privacy.retention_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-rights" title={t('legal.privacy.rights_title')}>
        <p>{t('legal.privacy.rights_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-controller" title={t('legal.privacy.controller_title')}>
        <p>{t('legal.privacy.controller_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-processors" title={t('legal.privacy.processors_title')}>
        <p>{t('legal.privacy.processors_body')}</p>
      </LegalSection>

      <LegalSection id="legal-privacy-security" title={t('legal.privacy.security_title')}>
        <p>{t('legal.privacy.security_body')}</p>
      </LegalSection>
    </LegalPage>
  );
}
