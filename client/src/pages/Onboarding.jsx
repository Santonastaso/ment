import { validCapacity } from '../lib/capacity.mjs';
﻿import { Link } from 'react-router-dom';
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import SkillTagInput from '../components/SkillTagInput.jsx';
import TeachSkillsEditor from '../components/TeachSkillsEditor.jsx';
import CareerEntryFields, { department } from '../components/CareerEntryFields.jsx';
import { Field } from '../components/ui/field.jsx';
import { hasPlaceholderName, onboardingErrorKey } from '../lib/onboarding.mjs';
import { Check } from 'lucide-react';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';
import { Button } from '../components/ui/button.jsx';
import { CITY_OPTIONS, normalizeCity } from '../../../shared/cities.mjs';
import { monthYearValue, parseMonthYear } from '../lib/monthYear.mjs';
import { Dropdown } from '../components/DirectoryFilter.jsx';

function SuggestedPill() {
  const { t } = useT();
  return <span className="ml-2 text-xs font-medium text-[var(--status-waiting-fg)]">{t('onboarding.import.suggested')}</span>;
}


export default function Onboarding() {
  const { user, updateUser } = useAuth();
  const { t } = useT();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [draftId, setDraftId] = useState(null);
  const [classifierSource, setClassifierSource] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [suggested, setSuggested] = useState(() => new Set());

  // Step 1 — Background
  const nameLocked = !!user?.external_source && !hasPlaceholderName(user?.name, user?.email);
  const [name, setName] = useState(hasPlaceholderName(user?.name, user?.email) ? '' : user?.name || '');
  const [persona, setPersona] = useState(user?.role === 'alumnus' ? 'alumnus' : 'student');
  const [program, setProgram] = useState(user?.program || '');
  const [cohortYear, setCohortYear] = useState(user?.cohort_year || '');
  const [location, setLocation] = useState(user?.location || '');
  const [locationChoice, setLocationChoice] = useState(() => CITY_OPTIONS.includes(user?.location) ? user.location : user?.location ? '__other' : '');
  const [bio, setBio] = useState(user?.bio || '');
  const [linkedinUrl, setLinkedinUrl] = useState(user?.linkedin_url || '');
  // start_date / end_date are "YYYY-MM" strings (native <input type="month"> format)
  const [career, setCareer] = useState([{ role: '', department: '', company: '', start_date: '', end_date: '' }]);

  // Step 4 — Availability: without it nobody knows when to ask.
  const [weeklyLimit, setWeeklyLimit] = useState(2);
  const [monthlyLimit, setMonthlyLimit] = useState(5);
  const [acceptsRequests, setAcceptsRequests] = useState(true);

  // Step 2 — Can teach: array of { skill, example_project }
  const [canTeach, setCanTeach] = useState([]);

  // Step 3 — Wants to learn
  const [wantsToLearn, setWantsToLearn] = useState([]);

  function addCareerRow() {
    setCareer([...career, { role: '', department: '', company: '', start_date: '', end_date: '' }]);
  }


  function removeCareer(idx) {
    setCareer(career.filter((_, i) => i !== idx));
  }

  function applyProposed(proposed, source) {
    const next = new Set();
    if (proposed.location) {
      const city = normalizeCity(proposed.location);
      setLocation(city);
      setLocationChoice(CITY_OPTIONS.includes(city) ? city : '__other');
      next.add('location');
    }
    if (proposed.bio) { setBio(proposed.bio); next.add('bio'); }
    const importedCareer = Array.isArray(proposed.career_history) && proposed.career_history.length
      ? proposed.career_history
      : [{ role_title: proposed.job_title || proposed.current_role || '', department: department(proposed.department) }];
    if (importedCareer[0].role_title || importedCareer[0].role || importedCareer[0].department) {
      setCareer(importedCareer.map(ch => ({
        role: ch.role || ch.role_title || proposed.job_title || proposed.current_role || '',
        department: department(ch.department || proposed.department),
        company: ch.company || '',
        description: ch.description || '',
        start_date: monthYearValue(ch.start_year, ch.start_month),
        end_date: monthYearValue(ch.end_year, ch.end_month),
      })));
      next.add('career');
    }
    if (Array.isArray(proposed.can_teach) && proposed.can_teach.length) {
      setCanTeach(proposed.can_teach);
      next.add('can_teach');
    }
    if (Array.isArray(proposed.wants_to_learn) && proposed.wants_to_learn.length) {
      setWantsToLearn(proposed.wants_to_learn);
      next.add('wants_to_learn');
    }
    setSuggested(next);
    setClassifierSource(source || '');
  }

  async function handleUpload(file) {
    if (!file || uploading) return;
    if (file.size > 10 * 1024 * 1024 || !/\.(pdf|docx)$/i.test(file.name)) {
      setError(t('onboarding.import.error'));
      return;
    }
    if (!aiConsent) {
      setError(t('onboarding.import.consentRequired'));
      return;
    }
    setUploading(true);
    setError('');
    const form = new FormData();
    form.append('file', file);
    form.append('kind', 'cv');
    try {
      // The agreement is stored before the file leaves the browser.
      await api.post('/users/me/consents', { purpose: 'ai_profile_import' });
      const res = await api.post('/profile/ingest', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setDraftId(res.data.draft_id);
      applyProposed(res.data.proposed, res.data.classifier_source);
      setStep(1);
    } catch (e) {
      console.error('Profile import failed:', e.response?.status, e.response?.data?.error || e.message);
      setError(t(onboardingErrorKey(e, true)));
    } finally {
      setUploading(false);
    }
  }

  async function handleFinish() {
    if (saving) return;
    if (!validCapacity(weeklyLimit, monthlyLimit)) { setError(t('profile.availability.invalid')); return; }
    if (!termsAccepted) { setError(t('onboarding.terms.required')); return; }
    if (!name.trim()) { setError(t('onboarding.error.nameRequired')); setStep(1); return; }
    if (!career[0]?.role.trim() || !career[0]?.department.trim()) {
      setError(t('onboarding.error.workExperienceRequired'));
      setStep(1);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const validCareer = career
        .filter((c, index) => index === 0 || c.role.trim() || c.department.trim() || c.company.trim() || c.description?.trim() || c.start_date || c.end_date)
        .map(c => {
          const s = parseMonthYear(c.start_date);
          const e = parseMonthYear(c.end_date);
          return {
            role: c.role,
            department: c.department,
            company: c.company,
            description: c.description || '',
            start_year: s.year,
            start_month: s.month,
            end_year: e.year,
            end_month: e.month,
          };
        });
      const primaryCareer = validCareer[0];
      const accepted = {
        name, department: primaryCareer.department, current_role: primaryCareer.role, location, bio,
        career_history: validCareer,
        can_teach: canTeach,
        wants_to_learn: wantsToLearn,
      };
      // Which Terms and Privacy notice they accepted, and when (GDPR Art. 7).
      await api.post('/users/me/consents', { purpose: 'terms_privacy' });
      // Availability goes first. Completing onboarding redirects away at once
      // (the profile update arrives live), so nothing may still be unsaved then.
      const weekly = Number(weeklyLimit);
      const monthly = Number(monthlyLimit);
      try {
        await api.put('/users/me', { weekly_meeting_limit: weekly, monthly_meeting_limit: monthly, mentorship_paused: !acceptsRequests });
      } catch {
        setError(t('onboarding.error.availabilitySave'));
        setStep(4);
        return;
      }
      const res = await api.post('/users/me/onboarding', {
        ...(draftId && { cvDraft: { id: draftId, review: accepted } }),
        name, seniority: user?.seniority ?? null,
        shadow_role_response: user?.shadow_role_response ?? null,
        department: primaryCareer.department, current_role: primaryCareer.role, location, bio,
        career: validCareer,
        can_teach: canTeach,
        wants_to_learn: wantsToLearn,
        program,
        cohort_year: cohortYear,
        persona,
        linkedin_url: linkedinUrl,
        linkedin_headline: null,
      });
      // The onboarding route sends a completed user on: back where they were headed, or to their home.
      updateUser({ ...res.data, weekly_meeting_limit: weekly, monthly_meeting_limit: monthly, mentorship_paused: !acceptsRequests });
    } catch (e) {
      setError(t(onboardingErrorKey(e)));
    } finally {
      setSaving(false);
    }
  }

  function handleContinue() {
    if (step === 1 && (!career[0]?.role.trim() || !career[0]?.department.trim())) {
      setError(t('onboarding.error.workExperienceRequired'));
      return;
    }
    setError('');
    setStep(current => current + 1);
  }

  const stepLabels = [
    t('onboarding.steps.import'), t('onboarding.steps.background'), t('onboarding.steps.teach'),
    t('onboarding.steps.learn'), t('onboarding.steps.availability'),
  ];

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">M</span>
          <div>
            <h1 className="text-xl font-medium tracking-[-0.01em] text-foreground">{t('onboarding.header.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('onboarding.header.subtitle')}</p>
          </div>
        </div>
        <LanguageSwitcher />
      </div>

      <p className="text-sm font-medium text-foreground" aria-live="polite">
        {t('onboarding.header.progress', { step: step + 1, total: stepLabels.length, title: stepLabels[step] })}
      </p>

      <div>
        {/* Progress */}
        <div className="flex items-center gap-2 mb-8">
          {[0, 1, 2, 3, 4].map(s => (
            <React.Fragment key={s}>
              <div className={`flex items-center gap-1 shrink-0 ${step >= s ? 'text-foreground' : 'text-muted-foreground'}`}>
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${step > s ? 'bg-primary border-primary text-white' : step === s ? 'border-primary text-foreground' : 'border-[var(--input)] text-muted-foreground'}`}>
                  {step > s ? <Check className="size-4" aria-hidden="true" /> : s + 1}
                </div>
                <span className="text-xs font-medium hidden md:block">{stepLabels[s]}</span>
              </div>
              {s < 4 && <div className={`flex-1 min-w-4 h-0.5 ${step > s ? 'bg-primary' : 'bg-[var(--border)]'}`} />}
            </React.Fragment>
          ))}
        </div>

        <div key={step} className="onboarding-step-content card p-6 space-y-6">
          {draftId && <p className="rounded-lg border border-[var(--border)] bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)] px-3 py-2 text-sm" role="note">
            {t('onboarding.import.reviewNotice')}
          </p>}
          {step === 0 && (
            <>
              <div>
                <h2 className="text-xl font-medium tracking-[-0.01em] text-foreground mb-1">{t('onboarding.import.title')}</h2>
                <p className="text-muted-foreground text-sm">
                  {t('onboarding.import.desc')}
                </p>
              </div>
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={aiConsent} onChange={e => setAiConsent(e.target.checked)} className="mt-0.5" />
                <span>{t('onboarding.import.consent')}</span>
              </label>
              <label className={`focus-within:ring-2 focus-within:ring-ring flex min-h-32 flex-col items-center justify-center rounded-xl border border-[var(--input)] bg-muted/40 p-6 text-center ${aiConsent ? 'cursor-pointer hover:bg-muted' : 'cursor-not-allowed opacity-60'}`}>
                <input
                  type="file"
                  accept=".docx,.pdf"
                  className="sr-only"
                  disabled={uploading || !aiConsent}
                  onChange={e => { if (e.target.files[0]) handleUpload(e.target.files[0]); e.target.value = ''; }}
                />
                {uploading ? <p className="text-sm text-muted-foreground">{t('onboarding.import.reading')}</p> : (
                  <>
                    <span className="rounded-[var(--control-radius)] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">{t('onboarding.import.browse')}</span>
                    <p className="text-xs text-muted-foreground mt-1">{t('onboarding.import.hint')}</p>
                  </>
                )}
              </label>
            </>
          )}

          {step === 1 && (
            <>
              <div>
                <h2 className="text-xl font-medium tracking-[-0.01em] text-foreground mb-1">{t('onboarding.background.title')}</h2>
                <p className="text-muted-foreground text-sm">{t('onboarding.background.desc')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <Field label={t('onboarding.fields.fullName')} value={name} onChange={event => setName(event.target.value)} readOnly={nameLocked} maxLength={160} hint={nameLocked ? t('onboarding.fields.nameLocked') : undefined} />
                </div>
                <h3 className="sm:col-span-2 text-base font-medium pt-3">{t('onboarding.background.academic')}</h3>
                <div className="sm:col-span-2">
                  <label className="label">{t('onboarding.persona.title')}</label>
                  <div className="flex gap-2">
                    {['student', 'alumnus'].map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPersona(p)}
                        aria-pressed={persona === p}
                        className={`h-14 flex-1 rounded-[var(--interactive-radius)] border text-base font-semibold transition-colors ${persona === p ? 'border-transparent bg-primary text-primary-foreground' : 'border-[var(--border)] bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'}`}
                      >
                        {t(`onboarding.persona.${p}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="label">{t('onboarding.fields.program')}</label>
                  <input className="input" value={program} onChange={e => setProgram(e.target.value)} placeholder={t('onboarding.fields.programPlaceholder')} />
                </div>
                <div>
                  <label className="label">{t('onboarding.fields.cohortYear')}</label>
                  <input className="input" type="number" min="1900" max="2100" value={cohortYear} onChange={e => setCohortYear(e.target.value)} placeholder="2024" />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">{t('onboarding.fields.location')}{suggested.has('location') && <SuggestedPill source={classifierSource} />} <span className="font-normal text-muted-foreground">{t('onboarding.fields.locationHint')}</span></label>
                  <Dropdown aria-label={t('onboarding.fields.location')} value={locationChoice} onChange={event => {
                    const choice = event.target.value;
                    setLocationChoice(choice);
                    if (choice === '__other') {
                      if (CITY_OPTIONS.includes(location)) setLocation('');
                    } else setLocation(choice);
                  }}>
                    <option value="">{t('onboarding.fields.locationPlaceholder')}</option>
                    {CITY_OPTIONS.map(city => <option key={city} value={city}>{city}</option>)}
                    <option value="__other">{t('onboarding.fields.locationOther')}</option>
                  </Dropdown>
                  {locationChoice === '__other' && <input className="input mt-2" aria-label={t('onboarding.fields.locationOther')} value={location} onChange={event => setLocation(event.target.value)} onBlur={event => setLocation(normalizeCity(event.target.value))} placeholder={t('onboarding.fields.locationOtherPlaceholder')} />}
                </div>
                <div className="sm:col-span-2">
                  <label className="label">{t('onboarding.fields.bio')}{suggested.has('bio') && <SuggestedPill source={classifierSource} />} <span className="font-normal text-muted-foreground">{t('onboarding.fields.optional')}</span></label>
                  <textarea className="input resize-none" rows={2} value={bio} onChange={e => setBio(e.target.value)} placeholder={t('onboarding.fields.bioPlaceholder')} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">{t('onboarding.fields.linkedin')}</label><input className="input" type="url" value={linkedinUrl} onChange={e => setLinkedinUrl(e.target.value)} placeholder="https://linkedin.com/in/..." />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="label mb-0">{t('onboarding.career.workExperience')}{suggested.has('career') && <SuggestedPill source={classifierSource} />}</label>
                  <button type="button" onClick={addCareerRow} className="text-sm text-primary hover:text-foreground font-medium">{t('onboarding.career.addRole')}</button>
                </div>
                <div className="space-y-3">
                  {career.map((c, i) => (
                    <div key={i} className="onboarding-career-entry rounded-lg p-3 space-y-2">
                      <CareerEntryFields value={c} required={i === 0} descriptionLabel={t('onboarding.career.projects')} onChange={next => setCareer(current => current.map((entry, index) => index === i ? next : entry))} />
                      {career.length > 1 && (
                        <button type="button" onClick={() => removeCareer(i)} className="text-xs text-destructive hover:underline">{t('onboarding.career.remove')}</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <>
              <div>
                <h2 className="text-xl font-medium tracking-[-0.01em] text-foreground mb-1">{t('onboarding.teach.title')}{suggested.has('can_teach') && <SuggestedPill source={classifierSource} />}</h2>
                <p className="text-muted-foreground text-sm">{t('onboarding.teach.desc')}</p>
              </div>
              <TeachSkillsEditor
                value={canTeach}
                onChange={setCanTeach}
                placeholder={t('onboarding.teach.placeholder')}
                ariaLabel={t('onboarding.teach.aria')}
              />
              {canTeach.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('onboarding.teach.empty')}</p>
              )}
            </>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <>
              <div>
                <h2 className="text-xl font-medium tracking-[-0.01em] text-foreground mb-1">{t('onboarding.learn.title')}{suggested.has('wants_to_learn') && <SuggestedPill source={classifierSource} />}</h2>
                <p className="text-muted-foreground text-sm">{t('onboarding.learn.desc')}</p>
              </div>
              <SkillTagInput
                value={wantsToLearn}
                onChange={setWantsToLearn}
                placeholder={t('onboarding.learn.placeholder')}
                ariaLabel={t('onboarding.learn.aria')}
              />
            </>
          )}

          {/* STEP 4 */}
          {step === 4 && (
            <>
              <div>
                <h2 className="text-xl font-medium tracking-[-0.01em] text-foreground mb-1">{t('onboarding.availability.title')}</h2>
                <p className="text-muted-foreground text-sm">{t('onboarding.availability.desc')}</p>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={acceptsRequests} onChange={e => setAcceptsRequests(e.target.checked)} data-testid="onboarding-accepts-requests" />
                <span>{t('onboarding.availability.accept')}</span>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label block">{t('profile.availability.weekly')}
                  <input type="number" min="1" max="50" className="input mt-1" disabled={!acceptsRequests && validCapacity(weeklyLimit, monthlyLimit)} aria-label={t('profile.availability.weeklyLimit')} value={weeklyLimit} onChange={e => setWeeklyLimit(e.target.value)} />
                </label>
                <label className="label block">{t('profile.availability.monthly')}
                  <input type="number" min="1" max="200" className="input mt-1" disabled={!acceptsRequests && validCapacity(weeklyLimit, monthlyLimit)} aria-label={t('profile.availability.monthlyLimit')} value={monthlyLimit} onChange={e => setMonthlyLimit(e.target.value)} />
                </label>
              </div>
              <label className="flex items-start gap-2 border-t border-[var(--border-subtle)] pt-4 text-sm">
                <input type="checkbox" className="mt-0.5" checked={termsAccepted} onChange={e => setTermsAccepted(e.target.checked)} data-testid="onboarding-accept-terms" />
                <span>
                  {t('onboarding.terms.before')}
                  <Link to="/terms" target="_blank" rel="noreferrer" className="underline">{t('onboarding.terms.termsLink')}</Link>
                  {t('onboarding.terms.middle')}
                  <Link to="/privacy" target="_blank" rel="noreferrer" className="underline">{t('onboarding.terms.privacyLink')}</Link>
                  {t('onboarding.terms.after')}
                </span>
              </label>
            </>
          )}

          {step === 4 && !validCapacity(weeklyLimit, monthlyLimit)
            ? <p role="alert" className="text-destructive text-sm">{t('profile.availability.invalid')}</p>
            : error && <p role="alert" className="text-destructive text-sm">{error}</p>}

          <div className="flex justify-between pt-2">
            {step > 0 ? (
              <Button onClick={() => { setError(''); setStep(s => s - 1); }} variant="outline" disabled={saving || uploading}>{t('onboarding.nav.back')}</Button>
            ) : <div />}

            {step === 0 ? (
              <Button onClick={() => { setError(''); setStep(1); }} disabled={uploading}>{t('onboarding.nav.skip')}</Button>
            ) : step < 4 ? (
              <Button onClick={handleContinue}>
                {t('onboarding.nav.continue')}
              </Button>
            ) : (
              <Button onClick={handleFinish} disabled={saving || !validCapacity(weeklyLimit, monthlyLimit)}>
                {saving ? t('onboarding.nav.saving') : t(persona === 'alumnus' ? 'onboarding.nav.finishAlumnus' : 'onboarding.nav.finish')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
