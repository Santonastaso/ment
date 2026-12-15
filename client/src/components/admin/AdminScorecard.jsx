import { useT } from '../../i18n/index.jsx';
import { Surface, SurfaceBody, SurfaceHeader } from '../Surface.jsx';
import { Button } from '../ui/button.jsx';
import { metricEvidence } from './AdminPmKpis.jsx';

// Grid places for the scorecard (literal class names, so the build keeps them).
const SCORE_COLUMNS = ['lg:col-start-1', 'lg:col-start-2', 'lg:col-start-3'];
const SCORE_ROWS = ['lg:row-start-2', 'lg:row-start-3', 'lg:row-start-4'];

// The scorecard as a CSV for reporting: what each number is and how it is counted.
function exportScorecard(groups, t) {
  const cell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const rows = [[t('admin.scorecard.csvGroup'), t('admin.scorecard.csvMetric'), t('admin.scorecard.csvValue'), t('admin.scorecard.csvContext'), t('admin.scorecard.csvCounted')]];
  for (const group of groups) for (const item of group.items) {
    rows.push([t(`admin.scorecard.group.${group.key}`), t(`admin.score.${item.key}.label`), item.value ?? t('admin.scorecard.notEnough'),
      item.sub || t(`admin.score.${item.key}.means`), t(`admin.score.${item.key}.counted`)]);
  }
  const blob = new Blob(['\uFEFF', rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: `ment-scorecard-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminScorecard({ kpis, programme, scorecard }) {
  const { t } = useT();
  // Eight numbers in three groups; each carries its own plain explanation.
  const pm = key => metricEvidence(kpis, key);
  const percent = n => (n == null ? null : `${n}%`);
  const replyTime = hours => (hours == null ? null : hours < 24 ? t('admin.score.hours', { count: hours }) : t('admin.score.days', { count: Math.round((hours / 24) * 10) / 10 }));
  const engagement = pm('alumniEngagementRate');
  const reach = pm('connectionCoverageRate');
  const meaningful = pm('meaningfulConnections');
  const intent = pm('intentToContinueRate');
  const scorecardGroups = [
    { key: 'success', items: [
      { key: 'engagement', value: percent(engagement.value), sub: engagement.value != null && engagement.denominator ? t('admin.score.engagement.sub', { engaged: engagement.numerator, total: engagement.denominator }) : null },
      { key: 'acceptance', value: percent(programme?.headline?.acceptance_rate), sub: programme?.headline?.requests != null ? t('admin.headline.acceptanceSub', { count: programme.headline.requests }) : null },
      { key: 'reach', value: percent(reach.value), sub: reach.value != null && reach.denominator ? t('admin.score.reach.sub', { reached: reach.numerator, total: reach.denominator }) : null },
    ] },
    { key: 'impact', items: [
      { key: 'connections', value: meaningful.value, sub: scorecard?.new_connections_30d != null ? t('admin.headline.recent', { count: scorecard.new_connections_30d }) : null },
      { key: 'crossField', value: percent(scorecard?.cross_field_share), sub: scorecard?.cross_field_pairs != null ? t('admin.score.crossField.sub', { count: scorecard.cross_field_pairs }) : null },
      { key: 'benefit', value: percent(scorecard?.benefit_rate), sub: scorecard?.benefit_rate != null
        ? [t('admin.score.benefit.sub', { count: scorecard.benefit_answers }), intent.value != null && t('admin.score.benefit.intent', { rate: intent.value })].filter(Boolean).join(' · ') : null },
    ] },
    { key: 'scale', items: [
      { key: 'capacity', value: percent(scorecard?.capacity_used), sub: programme?.recruit?.length ? t('admin.score.capacity.sub', { count: programme.recruit.length }) : null },
      { key: 'reply', value: replyTime(scorecard?.median_reply_hours), sub: null },
    ] },
  ];

  return (
    <Surface className="profile-section" data-testid="scorecard">
      <SurfaceHeader title={t('admin.scorecard.title')} description={t('admin.scorecard.description')}
        action={<Button type="button" variant="outline" size="sm" onClick={() => exportScorecard(scorecardGroups, t)} data-testid="scorecard-export">{t('admin.scorecard.export')}</Button>} />
      <SurfaceBody className="pt-5">
        {/* One grid for all three groups, so tiles line up row by row;
            on a phone each group simply stacks. */}
        <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 lg:grid-cols-3">
          {scorecardGroups.map((group, column) => (
            <section key={group.key} data-testid={`scorecard-${group.key}`} aria-labelledby={`scorecard-${group.key}-title`} className="mb-4 lg:contents">
              <div className={`${SCORE_COLUMNS[column]} lg:row-start-1`}>
                <h3 id={`scorecard-${group.key}-title`} className="text-[11px] font-semibold uppercase leading-4 tracking-wide text-muted-foreground">
                  {t(`admin.scorecard.group.${group.key}`)}<span className="font-normal normal-case tracking-normal"> · {t(`admin.scorecard.group.${group.key}Help`)}</span>
                </h3>
              </div>
              <ul className="mt-2 space-y-2 lg:contents">
                {group.items.map((item, row) => (
                  <li key={item.key} data-testid={`score-${item.key}`} className={`${SCORE_COLUMNS[column]} ${SCORE_ROWS[row]} flex h-full flex-col rounded-[var(--item-radius)] border border-[var(--border)] bg-card px-3.5 py-3`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-medium text-foreground">{t(`admin.score.${item.key}.label`)}</p>
                      {item.value == null
                        ? <span className="shrink-0 text-xs text-muted-foreground">{t('admin.scorecard.notEnough')}</span>
                        : <span className="shrink-0 text-xl font-semibold tabular-nums leading-none text-foreground">{item.value}</span>}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{item.sub || t(`admin.score.${item.key}.means`)}</p>
                    <details className="mt-1 text-[11px] text-muted-foreground">
                      <summary className="w-fit cursor-pointer">{t('admin.scorecard.howCounted')}</summary>
                      <p className="mt-1">{t(`admin.score.${item.key}.counted`)}</p>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </SurfaceBody>
    </Surface>
  );
}
