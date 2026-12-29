import { validCapacity } from '../lib/capacity.mjs';
import { shapeCareer, safeLinkedInHref, conciseHeadline, attachSkillEvidence } from '../lib/profile.mjs';
import React, { useState, useEffect } from 'react';
import { Link, useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import SkillTagInput from '../components/SkillTagInput.jsx';
import TeachSkillsEditor from '../components/TeachSkillsEditor.jsx';
import SkillCloud, { SkillCloudFilters } from '../components/SkillCloud.jsx';
import { Field } from '../components/ui/field.jsx';
import ProfileData from '../components/profile/ProfileData.jsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog.jsx';
import SessionRequestModal from '../components/SessionRequestModal.jsx';

import { departmentOptions } from '../components/CareerEntryFields.jsx';
import CvImport from '../components/CvImport.jsx';
import { formatDay } from '../lib/utils.js';
import ProfileReflection from '../components/ProfileReflection.jsx';
import MeetingReflectionHistory from '../components/MeetingReflectionHistory.jsx';
import { PageShell } from '../components/PageShell.jsx';
import { useConfirm } from '../components/ui/confirm.jsx';
import CareerHistory from '../components/profile/CareerHistory.jsx';
import PageHeader from '../components/PageHeader.jsx';
import PageTabs from '../components/PageTabs.jsx';
import { Surface, SurfaceBody, SurfaceHeader } from '../components/Surface.jsx';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { ArrowLeft, Settings, Info } from 'lucide-react';
import api from '../api/index.js';
import { supabase } from '../lib/supabase.js';
import { useT } from '../i18n/index.jsx';
import { sessionPath } from '../lib/conversationLinks.mjs';


export default function Profile() {
  const { id } = useParams();
  const { user: currentUser, updateUser } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { t, lang } = useT();

  const isOwnProfile = !id || (currentUser?.id != null && id === currentUser.id);
  const targetId = isOwnProfile ? currentUser?.id : id;

  // Subpage tabs — the profile is too dense for one long page. State lives
  // in the URL (?tab=) so back/forward and deep links behave.
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'overview';
  const settings = isOwnProfile && ['availability', 'data'].includes(rawTab);
  const validTabs = settings ? ['availability', 'data']
    : isOwnProfile ? ['overview', 'skills', 'experience', 'reflections'] : ['overview', 'experience'];
  const tab = validTabs.includes(rawTab) ? rawTab : 'overview';
  // Arrived from a chat result: offer the way back to that conversation.
  const fromChat = !isOwnProfile && searchParams.get('from') === 'chat';
  const chatThread = searchParams.get('thread');
  function setTab(next) {
    if (!validTabs.includes(next) || next === tab) return;
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') params.delete('tab'); else params.set('tab', next);
    setSearchParams(params);
  }

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [toast, setToast] = useState('');
  const [reflectionDraft, setReflectionDraft] = useState({ support_needed: '', managed_well: '' });
  const [reflectionOpen, setReflectionOpen] = useState(false);
  const [profileInfo, setProfileInfo] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  // Arriving from a finished meeting opens the check-in straight away.
  useEffect(() => {
    if (!isOwnProfile || searchParams.get('checkin') !== '1') return;
    setReflectionOpen(true);
    const params = new URLSearchParams(searchParams);
    params.delete('checkin');
    setSearchParams(params, { replace: true });
  }, [isOwnProfile, searchParams]);
  const reflectionTriggerRef = React.useRef(null);
  const [skillFilter, setSkillFilter] = useState('all');
  const [notifyEmail, setNotifyEmail] = useState('');
  const [notifySaving, setNotifySaving] = useState(false);
  const [notifyError, setNotifyError] = useState('');
  const [notifyPending, setNotifyPending] = useState(false);
  const notificationVerification = React.useRef(null);

  // Edit form state
  const [form, setForm] = useState({});
  const [wantsToLearn, setWantsToLearn] = useState([]);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [capacity, setCapacity] = useState(null);
  const [capacityDraft, setCapacityDraft] = useState({ weekly_limit: '', monthly_limit: '' });
  const [capacityError, setCapacityError] = useState('');

  useEffect(() => {
    setReflectionDraft({ support_needed: '', managed_well: '' });
    setEditing(false);
    setShowModal(false);
  }, [targetId]);

  useEffect(() => {
    if (!targetId) return;
    async function load() {
      setLoading(true);
      setLoadError(false);
      try {
        const res = await api.get(isOwnProfile ? '/users/me' : `/users/${targetId}`);
        let loadedProfile = res.data;
        if (isOwnProfile) {
          const evidenceResponse = await api.get('/users/me/skill-evidence');
          loadedProfile = attachSkillEvidence(loadedProfile, evidenceResponse.data);
        }
        setProfile(loadedProfile);
        if (isOwnProfile) {
          setForm({
            department: res.data.department,
            current_role: res.data.current_role,
            location: res.data.location || '',
            bio: res.data.bio || '',
            program: res.data.program || '',
            cohort_year: res.data.cohort_year || '',
            linkedin_url: res.data.linkedin_url || ''
          });
          setNotifyEmail(res.data.notification_email || '');
          setWantsToLearn(res.data.skills?.filter(s => s.type === 'wants_to_learn').map(s => s.skill) || []);
          try {
            setCapacityError('');
            const capacityResponse = await api.get('/users/me/capacity');
            setCapacity(capacityResponse.data);
            setCapacityDraft({ weekly_limit: capacityResponse.data.weekly_limit, monthly_limit: capacityResponse.data.monthly_limit });
          } catch {
            setCapacity(null);
            setCapacityError(t('components.sessionRequest.errorGeneric'));
          }
        }
      } catch (requestError) {
        setLoadError(requestError?.response?.status === 429 ? 'rate_limited' : 'load');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [targetId, isOwnProfile, loadAttempt]);

  useEffect(() => {
    if (!isOwnProfile || loading) return;
    const token = new URLSearchParams(hash.slice(1)).get('verify-notification-email');
    if (!token || notificationVerification.current === token) return;
    notificationVerification.current = token;
    let active = true;
    supabase.rpc('confirm_notification_email', { p_token: token }).then(async ({ data, error }) => {
      if (!active) return;
      if (error || !data) { setNotifyError(t('profile.notifyEmail.verificationInvalid')); return; }
      const { data: updated } = await api.get('/users/me');
      if (!active) return;
      setProfile(previous => ({ ...previous, notification_email: updated.notification_email }));
      setNotifyEmail(updated.notification_email || '');
      setNotifyPending(false);
      showToast(t('profile.notifyEmail.verified'));
    }).catch(() => { if (active) setNotifyError(t('profile.notifyEmail.verificationInvalid')); })
      .finally(() => { if (active) navigate(`${window.location.pathname}${window.location.search}`, { replace: true }); });
    return () => { active = false; };
  }, [hash, isOwnProfile, loading, navigate, t]);

  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  }

  // Saved on its own rather than with the profile form: it lives on a
  // different tab and an empty value is meaningful (fall back to the login).
  async function handleSaveNotifyEmail() {
    const value = notifyEmail.trim().toLowerCase();
    if (value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      setNotifyError(t('profile.notifyEmail.invalid'));
      return;
    }
    setNotifySaving(true);
    setNotifyError('');
    try {
      if (value) {
        const { error } = await supabase.functions.invoke('request-notification-email-change', { body: { email: value } });
        if (error) throw error;
        setNotifyPending(true);
        showToast(t('profile.notifyEmail.verificationSent'));
      } else {
        const { data, error } = await supabase.rpc('clear_notification_email');
        if (error || !data) throw error || new Error('clear_failed');
        setProfile(prev => ({ ...prev, notification_email: null }));
        setNotifyPending(false);
        showToast(t('profile.notifyEmail.saved'));
      }
    } catch {
      setNotifyError(t('components.sessionRequest.errorGeneric'));
    } finally {
      setNotifySaving(false);
    }
  }

  async function handleSaveProfile() {
    setSaving(true);
    try {
      const res = await api.put('/users/me', form);
      setProfile(prev => ({ ...prev, ...res.data }));
      updateUser(res.data);
      setEditing(false);
      showToast(t('profile.toast.profileUpdated'));
    } catch {
      showToast(t('components.sessionRequest.errorGeneric'));
    } finally {
      setSaving(false);
    }
  }

  const [refreshFailed, setRefreshFailed] = useState(false);
  const refreshVersion = React.useRef(0);
  async function refreshProfile() {
    const version = ++refreshVersion.current;
    try {
      const [res, evidence] = await Promise.all([api.get('/users/me'), api.get('/users/me/skill-evidence')]);
      if (version !== refreshVersion.current) return;
      const updated = attachSkillEvidence(res.data, evidence.data);
      setProfile(updated);
      setWantsToLearn(updated.skills?.filter(s => s.type === 'wants_to_learn').map(s => s.skill) || []);
      setRefreshFailed(false);
    } catch {
      if (version === refreshVersion.current) setRefreshFailed(true);
    }
  }

  async function handleDeleteSkillFromBubble(entry) {
    if (!entry?.id) return;
    if (!(await confirm(t('profile.confirmRemoveSkill', { skill: entry.skill })))) return;
    try {
      await api.delete(`/users/me/skills/${entry.id}`);
      await refreshProfile();
      showToast(t('profile.toast.skillRemoved', { skill: entry.skill }));
    } catch {
      showToast(t('profile.toast.skillRemoveError'));
    }
  }

  async function handleTeachSkillsChange(next) {
    const prev = (profile?.skills || []).filter(s => s.type === 'can_teach');

    // Reject only new/changed evidence; preserve legacy examples until edited.
    if (next.some(n => {
      const old = prev.find(p => p.id === n.id);
      return (!old || (old.example_project || '') !== (n.example_project || '')) && (n.example_project || '').length > 80;
    })) throw new Error('evidence_too_long');

    await api.post('/users/me/skills/batch', { type: 'can_teach', skills: next });
    await refreshProfile();
    showToast(t('profile.toast.skillsUpdated'));
  }

  async function handleWantsToLearnChange(next) {
    const prev = (profile?.skills || []).filter(s => s.type === 'wants_to_learn');
    await api.post('/users/me/skills/batch', {
      type: 'wants_to_learn',
      skills: next.map(skill => ({ skill, id: prev.find(p => p.skill.toLowerCase() === skill.toLowerCase())?.id })),
    });
    await refreshProfile();
    showToast(t('profile.toast.skillsUpdated'));
  }

  async function setAvailability({ paused }) {
    setAvailabilitySaving(true);
    setCapacityError('');
    try {
      await api.put('/users/me', { mentorship_paused: paused });
      setProfile(previous => ({ ...previous, mentorship_paused: paused }));
      updateUser({ mentorship_paused: paused });
      showToast(t('profile.toast.availabilityUpdated'));
    } catch {
      setCapacityError(t('components.sessionRequest.errorGeneric'));
    } finally {
      setAvailabilitySaving(false);
    }
  }

  async function saveCapacity() {
    if (!validCapacity(capacityDraft.weekly_limit, capacityDraft.monthly_limit)) return;
    const weekly = Number(capacityDraft.weekly_limit);
    const monthly = Number(capacityDraft.monthly_limit);
    setAvailabilitySaving(true);
    setCapacityError('');
    try {
      await api.put('/users/me', { weekly_meeting_limit: weekly, monthly_meeting_limit: monthly });
      const limits = { weekly_limit: weekly, monthly_limit: monthly };
      setCapacity(current => ({ ...current, ...limits }));
      setCapacityDraft(limits);
      showToast(t('profile.toast.availabilityUpdated'));
    } catch {
      setCapacityError(t('components.sessionRequest.errorGeneric'));
    } finally {
      setAvailabilitySaving(false);
    }
  }

  async function cvApplied(saved) {
    updateUser(saved);
    await refreshProfile();
    setEditing(false);
    showToast(t('profile.toast.profileUpdated'));
  }


  const linkedinHref = safeLinkedInHref(profile?.linkedin_url);
  const linkedinDisplay = linkedinHref ? linkedinHref.replace(/^https:\/\/(?:www\.)?/i, '').replace(/\/$/, '') : '';
  const headlineSummary = conciseHeadline(profile || {});

  const pageTitle = settings ? t('profile.settingsTitle') : isOwnProfile ? t('nav.myProfile') : t('profile.pageTitle');

  if (loading) {
    return (
      <PageShell className="gap-0">
        <PageHeader title={pageTitle} />
        <Skeleton className="mb-5 h-36 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </PageShell>
    );
  }

  if (loadError || !profile) return <PageShell><p role="alert">{t(loadError === 'rate_limited' ? 'profile.error.lookupLimit' : 'profile.error.load')}</p><Button onClick={() => setLoadAttempt(value => value + 1)}>{t('explorer.retry')}</Button></PageShell>;

  const skills = profile.skills || [];
  const hasSkills = Boolean(profile.skillProgress?.length || skills.length);
  const teachSkills = skills.filter(s => s.type === 'can_teach');
  const teachEditorValue = teachSkills.map(s => ({ id: s.id, skill: s.skill, example_project: s.example_project || '' }));

  const firstName = profile.name?.split(' ')[0];
  const profileFacts = [
    profile.role && t(`profile.persona.${profile.role}`, profile.role),
    profile.department,
    profile.program,
    profile.cohort_year && t('profile.fields.classOf', { year: profile.cohort_year }),
    profile.location,
  ].filter(Boolean);
  const skillTitle = isOwnProfile
    ? t('profile.skillLandscape.titleOwn')
    : t('profile.skillLandscape.titleOther', { name: firstName });

  return (
    <PageShell className="profile-page gap-0">
      <PageHeader
        title={pageTitle}
        action={isOwnProfile ? (
          <ButtonLink variant="outline" size="sm" className="profile-settings-link"
            to={settings ? '/profile' : '/profile?tab=availability'}
            aria-label={t(settings ? 'nav.myProfile' : 'profile.settingsTitle')}>
            {settings ? <ArrowLeft aria-hidden="true" /> : <Settings aria-hidden="true" />}
            <span>{t(settings ? 'nav.myProfile' : 'profile.settingsTitle')}</span>
          </ButtonLink>
        ) : fromChat ? (
          <Button type="button" variant="ghost" size="sm"
            onClick={() => navigate(chatThread ? `/?thread=${encodeURIComponent(chatThread)}` : '/')}>
            <ArrowLeft aria-hidden="true" />
            {t('profile.backToChat')}
          </Button>
        ) : null}
      />
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-primary bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground">
          {toast}
        </div>
      )}

      <div className="profile-workspace">
      <PageTabs
        className="profile-tabs"
        idPrefix="profile"
        label={t('profile.tabs.label')}
        tabs={validTabs.map(key => ({ key, label: t(`profile.tab.${key}`) }))}
        value={tab}
        onChange={setTab}
      />

      {refreshFailed && <div role="alert">{t('profile.toast.refreshFailed')} <Button type="button" onClick={refreshProfile}>{t('explorer.retry')}</Button></div>}
      <div key={targetId} id={`profile-panel-${tab}`} role="tabpanel" aria-labelledby={`profile-tab-${tab}`} tabIndex={0} className="profile-tab-content page-frame page-frame-body">
      {tab === 'overview' && (
      <div className={`profile-overview-layout${editing ? ' is-editing' : ''}`}>
      <Surface className="profile-section profile-overview-header">
        <SurfaceBody className="profile-overview-header-body space-y-3 px-4 pb-4 pt-4 sm:px-5 sm:pb-5 sm:pt-5">
          <div className="profile-identity-row flex items-start justify-between gap-3">
            <div className="profile-identity-main flex min-w-0 items-center gap-3">
              <Avatar className="size-12">
                <AvatarFallback className="text-base">
                  {profile.name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <h2 className="profile-identity-name">{profile.name}</h2>
                <div className="profile-identity-meta mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  {editing ? null : (
                    <>
                  {profileFacts.length > 0 && <span className="profile-identity-facts">{profileFacts.map(fact => <span key={fact}>{fact}</span>)}</span>}
                    </>
                  )}
                </div>
              </div>
            </div>
          {isOwnProfile && !editing && (
            <Link className="profile-availability" to="/profile?tab=availability" data-paused={!!profile.mentorship_paused}>
              {t(profile.mentorship_paused ? 'profile.availability.paused' : 'profile.openRequests')}
            </Link>
          )}
            <div className="flex shrink-0 flex-wrap gap-2">
              {isOwnProfile ? (
                editing ? (
                  <>
                    <Button variant="ghost" onClick={() => setEditing(false)}>{t('profile.btn.cancel')}</Button>
                    <Button onClick={handleSaveProfile} disabled={saving}>{saving ? t('profile.btn.saving') : t('profile.btn.save')}</Button>
                  </>
                ) : (
                  <>
                    <Button variant="outline" onClick={() => setEditing(true)}>{t('profile.btn.editProfile')}</Button>
                    {!profile.bio && !headlineSummary && !linkedinHref && (
                      <Button variant="ghost" onClick={() => setEditing(true)}>{t('profile.linkedin.add')}</Button>
                    )}
                  </>
                )
              ) : profile.session_id ? (
                <ButtonLink variant="outline" to={sessionPath({ id: profile.session_id, route_token: profile.session_token })}>
                  {t('profile.btn.openChat')}
                </ButtonLink>
              ) : profile.mentorship_available === false ? (
                <Button variant="outline" disabled>
                  {t('profile.btn.currentlyUnavailable')}
                </Button>
              ) : (
                <Button data-testid="request-session" onClick={() => setShowModal(true)}>{t('profile.btn.requestSession')}</Button>
              )}
            </div>
          </div>
          {!editing && (profile.bio || headlineSummary || linkedinHref) && (
            <section className="profile-about" aria-label={t('profile.about.title')}>
              <div className="profile-about-heading">
                <h3>{t('profile.about.title')}</h3>
                {linkedinHref ? <div className="profile-linkedin"><span>{t('profile.fields.linkedin')}</span><a href={linkedinHref} target="_blank" rel="noreferrer">{linkedinDisplay}</a></div>
                  : isOwnProfile ? <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>{t('profile.linkedin.add')}</Button> : null}
              </div>
              {(profile.bio || headlineSummary) && <p>{profile.bio || headlineSummary}</p>}
            </section>
          )}
          {!isOwnProfile && profile.mentorship_available === false && (
            <p className="mt-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium border-[var(--border)] bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]">
              {profile.mentorship_unavailable_until && new Date(profile.mentorship_unavailable_until) > new Date()
                ? t('profile.mentoring.pausedUntil', { date: formatDay(profile.mentorship_unavailable_until, lang) })
                : t('profile.mentoring.notAccepting')}
            </p>
          )}
          {editing ? (
            <div className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                label={t('profile.placeholder.role')}
                value={form.current_role}
                onChange={e => setForm(f => ({ ...f, current_role: e.target.value }))}
              />
              <Field
                label={t('profile.fields.department')}
                as="select"
                value={form.department}
                onChange={e => setForm(f => ({ ...f, department: e.target.value }))}
              >
                {departmentOptions(form.department).map(d => <option key={d} value={d}>{d}</option>)}
              </Field>
              {/* Program is assigned by the school, so it is shown but not offered. */}
              <Field
                label={t('profile.fields.program')}
                value={form.program}
                readOnly
                hint={t('profile.fields.setBySchool')}
              />
              <Field
                label={t('profile.fields.cohortYear')}
                type="number"
                min="1900"
                max="2100"
                value={form.cohort_year}
                onChange={e => setForm(f => ({ ...f, cohort_year: e.target.value }))}
              />
              <Field
                label={t('profile.placeholder.location')}
                value={form.location}
                onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
              />
              <Field
                label={t('profile.fields.linkedin')}
                type="url"
                value={form.linkedin_url}
                onChange={e => setForm(f => ({ ...f, linkedin_url: e.target.value }))}
              />
              <Field
                label={t('profile.placeholder.bio')}
                as="textarea"
                value={form.bio}
                onChange={e => setForm(f => ({ ...f, bio: e.target.value }))}
                className="sm:col-span-2 lg:col-span-3"
              />
              <div className="sm:col-span-2 lg:col-span-3"><CvImport profile={profile} onApplied={cvApplied} /></div>
            </div>
          ) : null}
        </SurfaceBody>
      </Surface>

      <div className="profile-overview-sections">
      <Surface className="profile-section overflow-visible">
        <SurfaceHeader
          title={skillTitle}
          action={isOwnProfile && hasSkills ? <SkillCloudFilters value={skillFilter} onChange={setSkillFilter} /> : null}
        />
        <SurfaceBody className="min-w-0 pt-3">
          {isOwnProfile && !hasSkills ? (
            <div>
              <p className="text-sm text-muted-foreground">{t('profile.skillLandscape.firstDay')}</p>
              <Button size="sm" variant="outline" className="mt-3" onClick={() => setTab('skills')}>{t('profile.skillLandscape.addSkills')}</Button>
            </div>
          ) : (
            <SkillCloud
              skillProgress={profile.skillProgress?.length ? profile.skillProgress : profile.skills || []}
              isOwnProfile={isOwnProfile}
              filter={skillFilter}
              onDeleteSkill={isOwnProfile ? handleDeleteSkillFromBubble : undefined}
            />
          )}

        {/* Expertise signature */}
        {profile.expertiseSignature?.length > 0 && (
          <div className="pt-1">
            <h3 className="mb-2 text-section font-semibold">{isOwnProfile ? t('profile.expertise.titleOwn') : t('profile.expertise.titleOther', { name: firstName })}</h3>
            <div className="flex flex-wrap gap-2">
              {profile.expertiseSignature.map(skill => (
                <Badge key={skill} variant="secondary" className="h-auto rounded-full bg-[var(--control-surface)] px-3 py-1 text-label text-foreground">{skill}</Badge>
              ))}
            </div>
          </div>
        )}
        </SurfaceBody>
      </Surface>

      {isOwnProfile && (
        <section className="profile-section profile-quick-reflection">
          <div className="reflection-actions flex items-center justify-between gap-4 py-1">
              <span className="flex min-w-0 items-center gap-1">
              <span className="block text-section font-semibold">{t('profile.reflection.quickTitle')}</span>
              <Button type="button" variant="ghost" size="icon-sm" onClick={(event) => { event.preventDefault(); setProfileInfo('reflection'); }} aria-label={t('profile.reflection.quickDesc')} title={t('profile.reflection.quickDesc')}><Info aria-hidden="true" /></Button>
            </span>
            <span className="flex shrink-0 flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={(event) => { event.preventDefault(); setTab('reflections'); }}>
                {t('profile.reflection.viewHistory')}
              </Button>
              <Button type="button" ref={reflectionTriggerRef} size="sm" aria-haspopup="dialog" onClick={(event) => { event.preventDefault(); setReflectionOpen(true); }}>
                {t('components.reflection.startCheckIn')}
              </Button>
            </span>
          </div>
          <div className="pt-3 sm:px-4">
            <ProfileReflection
              aiOff={!!profile.ai_opt_out}
              draft={reflectionDraft}
              onDraftChange={setReflectionDraft}
              onSkillsApplied={refreshProfile}
              open={reflectionOpen}
              returnFocus={reflectionTriggerRef}
              onOpenChange={setReflectionOpen}
            />
          </div>
        </section>
      )}
      </div>
      </div>
      )}

      {isOwnProfile && tab === 'skills' && (
        <div className="profile-skills-sections grid items-start lg:grid-cols-2">
          <div className="profile-skills-section min-w-0">
            <h3 className="mb-3 text-section font-semibold">{t('profile.manageSkills.canTeach')}</h3>
            <TeachSkillsEditor
              tileLayout
              value={teachEditorValue}
              onChange={handleTeachSkillsChange}
              placeholder={t('profile.skillInput.placeholder')}
              ariaLabel={t('profile.skillInput.ariaTeach')}
            />
          </div>

          <div className="profile-skills-section min-w-0">
            <h3 className="mb-3 text-section font-semibold">{t('profile.manageSkills.wantsToLearn')}</h3>
            <SkillTagInput
              tileLayout
              value={wantsToLearn}
              onChange={handleWantsToLearnChange}
              placeholder={t('profile.skillInput.placeholder')}
              ariaLabel={t('profile.skillInput.ariaLearn')}
            />
          </div>
        </div>
      )}

      {isOwnProfile && tab === 'availability' && (
        <div className="settings-stack">
          <section className="settings-panel settings-switch-row" aria-label={t('profile.availability.title')}>
            <p className="settings-heading" data-testid="availability-status" aria-live="polite">
              {t(profile.mentorship_paused ? 'profile.availability.paused' : 'profile.availability.acceptRequests')}
            </p>
            <button
              type="button"
              role="switch"
              className="availability-switch"
              data-testid="toggle-availability"
              aria-checked={!profile.mentorship_paused}
              aria-label={t('profile.availability.acceptRequests')}
              disabled={availabilitySaving}
              onClick={() => setAvailability({ paused: !profile.mentorship_paused })}
            />
          </section>
          {capacityError && <p role="alert" className="text-sm text-destructive">{capacityError}</p>}
          {capacity && (
            <section className="settings-panel settings-capacity" aria-labelledby="profile-limits-title">
              <header className="settings-panel-intro">
                <h3 id="profile-limits-title" className="settings-heading">{t('profile.availability.limits')}</h3>
                <p className="settings-hint">{t('profile.availability.capacityDesc')}</p>
              </header>
              {[
                { period: 'weekly', limit: capacityDraft.weekly_limit, booked: capacity.weekly_booked, max: 50 },
                { period: 'monthly', limit: capacityDraft.monthly_limit, booked: capacity.monthly_booked, max: 200 },
              ].map(item => {
                const percent = Math.max(0, Math.min(100, ((Number(item.booked) || 0) / Math.max(1, Number(item.limit) || 1)) * 100));
                const booked = t('profile.availability.booked', { booked: item.booked ?? 0, limit: item.limit });
                return (
                  <section key={item.period} className="settings-meter-row">
                    <div className="settings-meter-heading">
                      <div>
                        <h4 id={`capacity-label-${item.period}`} className="settings-heading">{t(`profile.availability.${item.period}`)}</h4>
                        <p className="settings-hint">{booked}</p>
                      </div>
                      <input type="number" min="1" max={item.max} className="input settings-limit"
                        aria-label={t(`profile.availability.${item.period}Limit`)} value={item.limit} disabled={availabilitySaving}
                        onChange={event => setCapacityDraft(previous => ({ ...previous, [`${item.period}_limit`]: event.target.value }))} />
                    </div>
                    <div className="settings-meter-track" role="meter" aria-labelledby={`capacity-label-${item.period}`}
                      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={booked}>
                      <div data-testid={`capacity-fill-${item.period}`} className="capacity-fill settings-meter-fill" style={{ width: `${percent}%` }} />
                    </div>
                  </section>
                );
              })}
              <div className="settings-panel-actions">
                {!validCapacity(capacityDraft.weekly_limit, capacityDraft.monthly_limit) &&
                  <p role="alert" className="text-sm text-destructive">{t('profile.availability.invalid')}</p>}
                <Button type="button" data-testid="save-availability" onClick={saveCapacity} disabled={availabilitySaving || !validCapacity(capacityDraft.weekly_limit, capacityDraft.monthly_limit)}>
                  {availabilitySaving ? t('profile.btn.saving') : t('profile.availability.saveCapacity')}
                </Button>
              </div>
            </section>
          )}
          <section className="settings-panel settings-notifications">
              <div className="settings-title-row">
                <h3 className="settings-heading">{t('profile.notifyEmail.title')}</h3>
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => setProfileInfo('notifications')} aria-label={t('profile.notifyEmail.help')} title={t('profile.notifyEmail.help')}><Info aria-hidden="true" /></Button>
              </div>
              <div className="settings-email-form">
                <Field
                  label={t('profile.notifyEmail.label')}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={notifyEmail}
                  onChange={e => { setNotifyEmail(e.target.value); setNotifyError(''); }}
                  placeholder={profile.email || ''}
                  className="min-w-0"
                />
                <Button variant="ghost" onClick={handleSaveNotifyEmail} disabled={notifySaving || notifyEmail === (profile.notification_email || '')}>
                  {notifySaving ? t('profile.btn.saving') : t('profile.btn.save')}
                </Button>
              </div>
              {notifyError && <p role="alert" className="mt-2 text-xs text-destructive">{notifyError}</p>}
              {notifyPending && <p role="status" className="mt-2 text-sm text-muted-foreground">{t('profile.notifyEmail.verificationSent')}</p>}
              {!notifyEmail && profile.email && (
                <p className="mt-2 text-xs text-muted-foreground">{t('profile.notifyEmail.usingLogin', { email: profile.email })}</p>
              )}
          </section>
        </div>
      )}

      {isOwnProfile && <ProfileData active={tab === 'data'} profile={profile} setProfile={setProfile}
        setProfileInfo={setProfileInfo} showToast={showToast} setToast={setToast} />}

      <CareerHistory active={tab === 'experience'} profile={profile} isOwnProfile={isOwnProfile}
        onImported={cvApplied} showToast={showToast}
        onSaved={saved => setProfile(previous => ({
          ...previous, career: shapeCareer([...(previous.career || []).filter(entry => entry.id !== saved.id), saved]),
        }))}
        onRemoved={id => setProfile(previous => ({ ...previous, career: previous.career.filter(entry => entry.id !== id) }))} />

      {isOwnProfile && tab === 'reflections' && (
        <>
          <Surface className="profile-section scroll-mt-8" id="reflection-log">
            <SurfaceHeader
              title={t('profile.reflection.weeklyTitle')}
              description={
                <>
                  {t('profile.reflection.descPrefix')}
                  <a href="https://esco.ec.europa.eu/en" target="_blank" rel="noreferrer" className="text-primary hover:underline">{t('profile.reflection.escoLink')}</a>
                  {t('profile.reflection.descSuffix')}
                </>
              }
            />
            <SurfaceBody className="pt-5">
              <ProfileReflection history aiOff={!!profile.ai_opt_out} draft={reflectionDraft} onDraftChange={setReflectionDraft} onSkillsApplied={refreshProfile} open={reflectionOpen} onOpenChange={setReflectionOpen} returnFocus={reflectionTriggerRef} />
            </SurfaceBody>
          </Surface>
          <Surface className="profile-section profile-reflection-meeting" id="meeting-reflection-log">
            <SurfaceHeader title={t('profile.reflection.meetingTitle')} description={t('profile.reflection.meetingDesc')} />
            <SurfaceBody className="pt-5"><MeetingReflectionHistory /></SurfaceBody>
          </Surface>
        </>
      )}
      </div>
      </div>

      {confirmDialog}
      <Dialog open={profileInfo !== null} onOpenChange={open => { if (!open) setProfileInfo(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{profileInfo === 'reflection' ? t('profile.reflection.quickTitle') : profileInfo === 'notifications' ? t('profile.notifyEmail.title') : profileInfo === 'data' ? t('profile.data.title') : profileInfo === 'ai' ? t('profile.ai.title') : t('profile.delete.title')}</DialogTitle>
            <DialogDescription>{profileInfo === 'reflection' ? t('profile.reflection.quickDesc') : profileInfo === 'notifications' ? t('profile.notifyEmail.help') : profileInfo === 'data' ? t('profile.data.help') : profileInfo === 'ai' ? `${t(profile.ai_opt_out ? 'profile.ai.offHelp' : 'profile.ai.onHelp')} ${t('profile.ai.cvConsentHelp')}` : t('profile.delete.help')}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
      {showModal && (
        <SessionRequestModal
          mentor={profile}
          onClose={() => setShowModal(false)}
          onSuccess={(session) => { setProfile((current) => ({ ...current, session_id: session.id, session_token: session.route_token, relationship_status: session.status })); setShowModal(false); showToast(t('profile.toast.sessionRequestSent')); }}
        />
      )}
    </PageShell>
  );
}
