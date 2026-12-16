import { useState, useRef, useEffect } from 'react';
import { useT } from '../../i18n/index.jsx';
import api from '../../api/index.js';
import { Surface, SurfaceBody, SurfaceHeader } from '../Surface.jsx';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ChevronDown, ChevronUp } from 'lucide-react';
import AdminScorecard from './AdminScorecard.jsx';

// How a field of study takes part in a skill, with the colours used across the app.
const SKILL_ROLES = [
  { key: 'offered', dot: 'bg-[var(--status-scheduled-fg)]', chip: 'bg-[var(--status-scheduled-bg)] text-[var(--status-scheduled-fg)]' },
  { key: 'wanted', dot: 'bg-[var(--status-attention-fg)]', chip: 'bg-[var(--status-attention-bg)] text-[var(--status-attention-fg)]' },
  { key: 'sessions', dot: 'bg-[var(--ink)]', chip: 'bg-[var(--control-surface)] text-foreground' },
];

function SectionToggle({ open, onToggle, label, testId }) {
  const { t } = useT();
  return (
    <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-label={`${open ? t('admin.common.hide') : t('admin.common.show')} ${label}`} data-testid={testId} onClick={onToggle}>
      {open ? <ChevronUp /> : <ChevronDown />}{open ? t('admin.common.hide') : t('admin.common.show')}
    </Button>
  );
}

export default function AdminOverview({ t }) {
  const requestIds = useRef({ kpis: 0 });
  const [loading, setLoading] = useState(true);
  const [fieldsOfStudy, setFieldsOfStudy] = useState(null);
  const [programme, setProgramme] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [programmeError, setProgrammeError] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [kpis, setKpis] = useState(null);
  const [directoryAccessHealth, setDirectoryAccessHealth] = useState(null);
  const [directoryAccessHealthLoading, setDirectoryAccessHealthLoading] = useState(false);
  async function loadKpis() {
    const id = ++requestIds.current.kpis;
    try {
      const res = await api.get('/admin/kpis');
      if (id === requestIds.current.kpis) setKpis(res.data);
    } catch {
      if (id === requestIds.current.kpis) setKpis(null);
    }
  }

  async function loadDirectoryAccessHealth() {
    setDirectoryAccessHealthLoading(true);
    try {
      const res = await api.get('/admin/directory-access-health');
      setDirectoryAccessHealth(res.data);
    } catch {
      setDirectoryAccessHealth(null);
    } finally {
      setDirectoryAccessHealthLoading(false);
    }
  }

  // Headline, funnel and alumni to recruit: school-wide totals, none under five (0094).
  // The scorecard figures the KPIs do not already cover (0096).
  async function loadScorecard() {
    try {
      const res = await api.get('/admin/scorecard');
      setScorecard(res.data);
    } catch {
      setScorecard(null);
    }
  }

  async function loadProgramme() {
    try {
      const res = await api.get('/admin/programme');
      setProgramme(res.data);
      setProgrammeError(false);
    } catch {
      setProgramme(null);
      setProgrammeError(true);
    }
  }

  // Fields of study and the skills they take part in: groups only, no counts
  // below five and no people (migration 0092).
  async function loadFieldsOfStudy() {
    try {
      const res = await api.get('/admin/fields-of-study');
      setFieldsOfStudy(res.data);
    } catch {
      setFieldsOfStudy(null);
    }
  }

  // The database pools small groups under one name; it is shown in the reader's language.
  const fieldName = field => (!field || field === 'Other departments' ? t('admin.fields.other') : field);
  // The step where the most people are lost, measured against the one before.
  const biggestDrop = (() => {
    const steps = programme?.funnel || [];
    let worst = null; let lost = 0;
    for (let i = 1; i < steps.length; i += 1) {
      const before = steps[i - 1].count; const now = steps[i].count;
      if (before && now != null && before - now > lost) { lost = before - now; worst = steps[i].step; }
    }
    return worst;
  })();

  useEffect(() => {
    loadProgramme().finally(() => setLoading(false));
    loadScorecard();
    loadKpis();
    loadDirectoryAccessHealth();
    loadFieldsOfStudy();
  }, []);

  return (
    <>
      {/* The programme in one view: a line of totals, then eight numbers in
          three groups (is it working, what ESSEC gains, will it hold). */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {[1, 2, 3].map(i => <div key={i} className="h-64 animate-pulse rounded-[var(--panel-radius)] border border-[var(--border)] bg-muted" />)}
        </div>
      ) : (
        <>
          {programmeError && <p role="status" data-testid="programme-unavailable" className="rounded-[var(--item-radius)] border border-[var(--border)] bg-card px-4 py-3 text-sm text-muted-foreground">{t('admin.programme.unavailable')}</p>}

          <AdminScorecard kpis={kpis} programme={programme} scorecard={scorecard} />

          <Surface className="profile-section" data-testid="directory-access-health">
            <SurfaceHeader
              title={t('admin.directoryHealth.title')}
              description={t('admin.directoryHealth.description')}
              action={<Button type="button" variant="outline" size="sm" onClick={loadDirectoryAccessHealth} disabled={directoryAccessHealthLoading}>{t('admin.common.refresh')}</Button>}
            />
            <SurfaceBody className="pt-5">
              {directoryAccessHealthLoading ? <p role="status" className="text-sm text-muted-foreground">{t('admin.common.loading')}</p>
                : directoryAccessHealth ? <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    ['directory_requests', 'admin.directoryHealth.requests'],
                    ['rate_limit_blocks', 'admin.directoryHealth.blocks'],
                    ['active_temporary_restrictions', 'admin.directoryHealth.restrictions'],
                  ].map(([key, label]) => <div key={key} className="rounded-[var(--item-radius)] border border-[var(--border)] bg-card px-3.5 py-3">
                    <p className="text-sm font-medium text-foreground">{t(label)}</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{directoryAccessHealth[key] ?? '—'}</p>
                  </div>)}
                </div> : <p role="status" className="text-sm text-muted-foreground">{t('admin.directoryHealth.unavailable')}</p>}
            </SurfaceBody>
          </Surface>

          <div className="mt-10 grid grid-cols-1 items-start gap-6 border-t border-[var(--border-subtle)] pt-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Surface className="profile-section" data-testid="funnel">
              <SurfaceHeader title={t('admin.funnel.title')} description={t('admin.funnel.description')} />
              <SurfaceBody className="pt-5">
                {programme?.funnel?.length ? (
                  <ol className="space-y-3">
                    {programme.funnel.map((step, index) => {
                      const top = programme.funnel[0]?.count;
                      const share = step.count != null && top ? Math.round((step.count / top) * 100) : null;
                      return (
                        <li key={step.step} data-testid="funnel-step" className={step.step === biggestDrop ? '-mx-2 rounded-[var(--item-radius)] bg-[var(--status-attention-bg)] px-2 py-1' : ''}>
                          <div className="mb-1 flex justify-between gap-2 text-sm">
                            <span className="font-medium text-foreground">{index + 1}. {t(`admin.funnel.${step.step}`)}</span>
                            <span className="tabular-nums text-muted-foreground">{step.count == null ? t('admin.funnel.few') : `${step.count}${share != null && index > 0 ? ` · ${share}%` : ''}`}</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            {share != null && <div className="h-full rounded-full bg-[var(--ink)]" style={{ width: `${share}%` }} />}
                          </div>
                          {step.step === biggestDrop && <p className="mt-1 text-xs text-[var(--status-attention-fg)]" data-testid="funnel-drop">{t('admin.funnel.biggestDrop')}</p>}
                        </li>
                      );
                    })}
                  </ol>
                ) : <p className="text-sm text-muted-foreground">{t(programme ? 'admin.fields.empty' : 'admin.programme.notLoaded')}</p>}
              </SurfaceBody>
            </Surface>

            <Surface className="profile-section" data-testid="recruit">
              <SurfaceHeader title={t('admin.recruit.title')} description={t('admin.recruit.description')} />
              <SurfaceBody className="pt-5">
                {programme?.recruit?.length ? (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {programme.recruit.map(gap => (
                      <li key={gap.skill} data-testid="recruit-row" className="py-2.5">
                        <p className="text-sm font-semibold text-foreground">{gap.skill}</p>
                        <p className="text-xs text-muted-foreground">
                          {t('admin.recruit.wanted', { count: gap.wanted })} · {gap.offered == null ? t('admin.recruit.offeredFew') : t('admin.recruit.offered', { count: gap.offered })}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">{t(programme ? 'admin.recruit.empty' : 'admin.programme.notLoaded')}</p>}
              </SurfaceBody>
            </Surface>
          </div>

          <div className="mt-10 grid grid-cols-1 items-start gap-6 border-t border-[var(--border-subtle)] pt-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            {/* Groups, never people: each field of study with its size
                (five or more) and thresholded completed-meeting activity. */}
            <Surface className="profile-section" data-testid="fields-of-study">
              <SurfaceHeader title={t('admin.fields.title')} description={t('admin.fields.description')}
                action={<SectionToggle open={fieldsOpen} onToggle={() => setFieldsOpen(open => !open)} label={t('admin.fields.title')} testId="fields-of-study-toggle" />} />
              {fieldsOpen && <SurfaceBody className="pt-5">
              {fieldsOfStudy?.fields?.length > 0 ? (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {fieldsOfStudy.fields.map(f => (
                    <li key={f.field ?? ''} data-testid="field-of-study-row" className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="min-w-0 truncate font-medium text-foreground">{fieldName(f.field)}</span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="tabular-nums text-muted-foreground">{t('admin.fields.members', { count: f.members })}</span>
                        <Badge variant={f.active ? 'secondary' : 'outline'} className={f.active ? 'bg-[var(--status-scheduled-bg)] text-[var(--status-scheduled-fg)]' : 'text-muted-foreground'}>
                          {f.active ? t('admin.fields.active') : t('admin.fields.quiet')}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">{t('admin.fields.empty')}</p>}
              </SurfaceBody>}
            </Surface>

            {/* Which fields of study offer, want and meet on each skill:
                lists of groups, without counts. */}
            <Surface className="profile-section" data-testid="skills-by-field">
              <SurfaceHeader title={t('admin.skillsByField.title')} description={t('admin.skillsByField.description')}
                action={<SectionToggle open={skillsOpen} onToggle={() => setSkillsOpen(open => !open)} label={t('admin.skillsByField.title')} testId="skills-by-field-toggle" />} />
              {skillsOpen && <SurfaceBody className="pt-5">
              {fieldsOfStudy?.skills?.length > 0 ? (
                <>
                  <div className="mb-4 flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {SKILL_ROLES.map(role => <span key={role.key} className="flex items-center gap-1.5"><i className={`inline-block size-2.5 rounded-full ${role.dot}`} />{t(`admin.skillsByField.${role.key}`)}</span>)}
                  </div>
                  <ul className="space-y-4">
                    {fieldsOfStudy.skills.map(skill => (
                      <li key={skill.skill} data-testid="skill-by-field-row">
                        <p className="text-sm font-semibold text-foreground">{skill.skill}</p>
                        <div className="mt-1.5 space-y-1">
                          {SKILL_ROLES.filter(role => skill[role.key]?.length).map(role => (
                            <div key={role.key} className="flex flex-wrap items-center gap-1.5">
                              <span className="w-20 shrink-0 text-xs text-muted-foreground">{t(`admin.skillsByField.${role.key}`)}</span>
                              {skill[role.key].map(field => (
                                <Badge key={field ?? ''} variant="secondary" className={role.chip}>{fieldName(field)}</Badge>
                              ))}
                            </div>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              ) : <p className="text-sm text-muted-foreground">{t('admin.skillsByField.empty')}</p>}
              </SurfaceBody>}
            </Surface>
          </div>
        </>
      )}

      </>
  );
}
