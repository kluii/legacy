import { useT } from '../../lib/i18n';
import { LegalPage, LegalSection } from './LegalPage';
import { contactEmail, useInstanceName } from './meta';

export function MentionsLegales() {
  const t = useT();
  const instanceName = useInstanceName();

  const toc = [
    { id: 'legal-editor', label: t('legal.mentions.editor_title') },
    { id: 'legal-host', label: t('legal.mentions.host_title') },
    { id: 'legal-director', label: t('legal.mentions.director_title') },
    { id: 'legal-ip', label: t('legal.mentions.ip_title') },
    { id: 'legal-mentions-contact', label: t('legal.contact.title') },
  ];

  return (
    <LegalPage title={t('legal.mentions.title')} intro={t('legal.mentions.intro')} toc={toc}>
      <LegalSection id="legal-editor" title={t('legal.mentions.editor_title')}>
        <p>
          {instanceName
            ? t('legal.mentions.editor_body', { instance_name: instanceName })
            : t('legal.mentions.editor_body_fallback')}
        </p>
      </LegalSection>

      <LegalSection id="legal-host" title={t('legal.mentions.host_title')}>
        <p>{t('legal.mentions.host_body')}</p>
      </LegalSection>

      <LegalSection id="legal-director" title={t('legal.mentions.director_title')}>
        <p>
          {contactEmail
            ? t('legal.mentions.director_body', { contact_email: contactEmail })
            : t('legal.mentions.director_body_fallback')}
        </p>
      </LegalSection>

      <LegalSection id="legal-ip" title={t('legal.mentions.ip_title')}>
        <p>{t('legal.mentions.ip_body')}</p>
      </LegalSection>

      <LegalSection id="legal-mentions-contact" title={t('legal.contact.title')}>
        <p>
          {contactEmail
            ? t('legal.contact.with_email', { contact_email: contactEmail })
            : t('legal.contact.without_email')}
        </p>
        {!contactEmail && (
          <p className="text-sm leading-relaxed text-mist">{t('legal.contact.configure_note')}</p>
        )}
      </LegalSection>
    </LegalPage>
  );
}
