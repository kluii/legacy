import { useT } from '../../lib/i18n';

export function StatsRow() {
  const t = useT();
  const stats = [
    { id: 'tools', value: t('landing.stat_tools_value'), label: t('landing.stat_tools_label') },
    { id: 'grace', value: t('landing.stat_grace_value'), label: t('landing.stat_grace_label') },
    { id: 'accounts', value: t('landing.stat_accounts_value'), label: t('landing.stat_accounts_label') },
  ];

  return (
    <section className="kl-section kl-stats kl-stats--thin2" id="kl-product" aria-labelledby="kl-stats-title">
      <div className="kl-wrap kl-thin2-row">
        <h2 id="kl-stats-title" className="kl-thin2-title">
          {t('landing.stats_title')}
        </h2>
        <dl className="kl-thin2-cells">
          {stats.map((stat) => (
            <div className="kl-thin2-cell" key={stat.id}>
              <dd className="kl-thin2-value">{stat.value}</dd>
              <dt className="kl-thin2-label">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
