import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/index.js';
import { useT } from '../i18n/index.jsx';
import { groupPath } from '../lib/conversationLinks.mjs';
import { PageShell } from '../components/PageShell.jsx';
import PageHeader from '../components/PageHeader.jsx';
import PageTabs from '../components/PageTabs.jsx';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Ellipsis, Plus, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog.jsx';
import { supabase } from '../lib/supabase.js';
import { useConfirm } from '../components/ui/confirm.jsx';
import { useAuth } from '../context/AuthContext.jsx';

function requestExpiryLabel(value, t) {
  const days = Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000));
  if (days === 0) return t('conversations.expiresToday');
  if (days === 1) return t('conversations.expiresOneDay');
  return t('conversations.expiresIn', { days });
}

function useGroupReview(load, refreshGroupRequests, saving, setSaving) {
  const { t } = useT();
  const [reviewTarget, setReviewTarget] = useState(null);
  const [requests, setRequests] = useState([]);
  const [reviewState, setReviewState] = useState('idle');
  const [reviewError, setReviewError] = useState('');
  const reviewVersion = useRef(0);
  const reviewFetch = useRef(false);
  const reviewSave = useRef(false);
  const reviewHeader = useRef(null);
  const restoreReviewFocus = useRef(false);
  useEffect(() => {
    if (reviewState !== 'ready' || !restoreReviewFocus.current) return;
    restoreReviewFocus.current = false;
    const frame = requestAnimationFrame(() => {
      const dialog = reviewHeader.current?.closest('[role="dialog"]');
      // Do not steal focus if the user moved to another control while waiting.
      if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [reviewState]);
  function openReview(group) {
    setReviewTarget(group);
    setRequests([]);
    void loadRequests(group);
  }

  function closeReview() {
    reviewVersion.current += 1;
    reviewFetch.current = false;
    restoreReviewFocus.current = false;
    setReviewTarget(null);
  }

  async function loadRequests(group, retry = false) {
    if (reviewFetch.current) return;
    reviewFetch.current = true;
    restoreReviewFocus.current = retry;
    const version = ++reviewVersion.current;
    setReviewState(retry ? 'retrying' : 'loading');
    setReviewError('');
    try {
      const { data } = await api.get(`/groups/${group.id}/requests`);
      if (version !== reviewVersion.current) return;
      if (!Array.isArray(data)) throw new Error('invalid_group_requests');
      setRequests(data);
      setReviewState('ready');
    } catch {
      if (version === reviewVersion.current) setReviewState('error');
    } finally {
      if (version === reviewVersion.current) reviewFetch.current = false;
    }
  }

  async function reviewRequest(request, accept) {
    if (saving || reviewSave.current) return;
    reviewSave.current = true;
    setSaving(true); setReviewError('');
    try {
      await api.post(`/groups/${reviewTarget.id}/requests`, { user_id: request.user_id, accept });
      setRequests(current => current.filter(item => item.user_id !== request.user_id));
      await Promise.all([load(), refreshGroupRequests().catch(() => {})]);
    } catch {
      setReviewError(t('groups.error.save'));
    } finally {
      reviewSave.current = false;
      setSaving(false);
    }
  }


  return { reviewTarget, requests, reviewState, reviewError, reviewHeader, openReview, closeReview, loadRequests, reviewRequest };
}

function useGroupRoster(load, confirm) {
  const { t } = useT();
  const [manageTarget, setManageTarget] = useState(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [roster, setRoster] = useState({ members: [], candidates: [] });
  const [manageLoading, setManageLoading] = useState(false);
  const [manageSaving, setManageSaving] = useState(false);
  const [manageError, setManageError] = useState('');
  const [rosterRevision, setRosterRevision] = useState(0);

  useEffect(() => {
    if (!manageTarget) return;
    let cancelled = false;
    setManageLoading(true);
    setRoster({ members: [], candidates: [] });
    const timer = setTimeout(async () => {
      const { data, error: rosterError } = await supabase.rpc('group_member_directory', {
        p_group_id: manageTarget.id, p_query: memberSearch.trim() || null,
      });
      if (!cancelled) {
        if (rosterError || !Array.isArray(data?.members) || !Array.isArray(data?.candidates)) {
          setManageError(t('groups.membersError'));
        } else { setRoster(data); setManageError(''); }
        setManageLoading(false);
      }
    }, memberSearch ? 250 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [manageTarget?.id, memberSearch, rosterRevision]);

  async function changeMember(member, add) {
    if (!manageTarget || manageSaving) return;
    if (!add && !(await confirm(t('groups.confirmRemove', { name: member.name })))) return;
    await updateRoster('manage_group_member', member.id, { p_add: add });
  }

  async function changeAdmin(member, admin) {
    if (!manageTarget?.is_owner || manageSaving) return;
    await updateRoster('manage_group_admin', member.id, { p_admin: admin });
  }

  async function updateRoster(rpc, userId, options) {
    setManageSaving(true); setManageError('');
    try {
      const { error } = await supabase.rpc(rpc, {
        p_group_id: manageTarget.id, p_user_id: userId, ...options,
      });
      if (error) throw error;
      setRosterRevision(current => current + 1);
      await load();
    } catch { setManageError(t('groups.error.save')); }
    finally { setManageSaving(false); }
  }

  return { manageTarget, setManageTarget, memberSearch, setMemberSearch, roster, manageLoading, manageSaving, manageError, setManageError, changeMember, changeAdmin };
}

export default function Groups() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { t } = useT();
  const { refreshGroupRequests } = useAuth();
  const [confirm, confirmDialog] = useConfirm();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [joinTarget, setJoinTarget] = useState(null);
  const [reason, setReason] = useState('');
  const { reviewTarget, requests, reviewState, reviewError, reviewHeader, openReview, closeReview, loadRequests, reviewRequest } = useGroupReview(load, refreshGroupRequests, saving, setSaving);
  const { manageTarget, setManageTarget, memberSearch, setMemberSearch, roster, manageLoading, manageSaving, manageError, setManageError, changeMember, changeAdmin } = useGroupRoster(load, confirm);
  const listVersion = useRef(0);
  const [groupActionsTarget, setGroupActionsTarget] = useState(null);
  const tab = params.get('tab') === 'explore' ? 'explore' : 'mine';
  function setTab(next) {
    setParams(current => {
      const updated = new URLSearchParams(current);
      if (next === 'explore') updated.set('tab', 'explore'); else updated.delete('tab');
      return updated;
    });
  }
  const isMine = group => group.joined || group.is_owner;
  const isManager = group => Boolean(group?.is_manager ?? group?.is_owner);
  const shownGroups = groups.filter(group => (tab === 'mine') === Boolean(isMine(group)));

  async function load() {
    const version = ++listVersion.current;
    try {
      const res = await api.get('/groups');
      if (version !== listVersion.current) return;
      setGroups(res.data || []);
      setError('');
    } catch {
      if (version === listVersion.current) setError(t('groups.error.load'));
    } finally {
      if (version === listVersion.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const refresh = () => load();
    window.addEventListener('focus', refresh);
    const channel = supabase.channel('groups-membership')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_join_requests' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, refresh)
      .subscribe();
    return () => { window.removeEventListener('focus', refresh); supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    const group = groups.find(item => item.id === Number(params.get('manage')));
    if (!isManager(group)) return;
    setManageTarget(group);
    setMemberSearch('');
    setManageError('');
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('manage');
      return next;
    }, { replace: true });
  }, [groups, params, setParams]);

  async function createGroup() {
    if (name.trim().length < 2 || saving) return;
    setSaving(true);
    setError('');
    try {
      const { data: created } = await api.post('/groups', { name: name.trim(), description: description.trim() });
      setManageTarget({ id: created.id, name: name.trim(), is_owner: true, is_manager: true });
      setTab('mine');
      setMemberSearch('');
      setName('');
      setDescription('');
      await load();
      setCreateOpen(false);
    } catch (e) {
      setError(t('groups.error.save'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleMembership(group) {
    if (saving) return;
    if (group.is_owner) return;
    if (group.joined && !(await confirm(t('groups.confirmLeave', { name: group.name })))) return;
    if (!group.joined && group.join_status !== 'pending') {
      setError(''); setReason(''); setJoinTarget(group);
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (group.joined) {
        await api.delete(`/groups/${group.id}/membership`);
      } else await api.delete(`/groups/${group.id}/join`);
      await load();
    } catch (e) {
      setError(t('groups.error.save'));
    } finally {
      setSaving(false);
    }
  }

  async function requestJoin(event) {
    event.preventDefault();
    if (!reason.trim() || saving) return;
    setSaving(true); setError('');
    try {
      await api.post(`/groups/${joinTarget.id}/join`, { reason: reason.trim() });
      await load(); setJoinTarget(null);
    } catch { setError(t('groups.error.save')); }
    finally { setSaving(false); }
  }

  return (
    <PageShell className="gap-0">
      <h1 className="sr-only">{t('groups.pageTitle')}</h1>
      <PageHeader as="h2" title={t('groups.list.title')} />
      <div className="groups-tab-toolbar">
        <PageTabs
          idPrefix="groups"
          label={t('groups.tabs.label')}
          tabs={[{ key: 'mine', label: t('groups.tab.mine') }, { key: 'explore', label: t('groups.tab.explore') }]}
          value={tab}
          onChange={setTab}
        />
        <Button
          type="button"
          size="sm"
          className="groups-create"
          aria-label={t('groups.create.title')}
          onClick={() => { setError(''); setCreateOpen(true); }}
        >
          <Plus className="size-4" aria-hidden="true" />
          <span className="groups-create-label">{t('groups.create.title')}</span>
        </Button>
      </div>
      <div id={`groups-panel-${tab}`} className="groups-tab-panel" role="tabpanel" aria-labelledby={`groups-tab-${tab}`}>
          {error && !createOpen && !joinTarget && !reviewTarget && <p className="mb-3 text-sm text-destructive" role="alert">{error}</p>}
          {loading ? (
            <div role="status" aria-label={t('common.loading')} className="page-frame page-frame-list">
              {[0, 1, 2].map(index => (
                <div key={index} className="flex items-center gap-3 px-5 py-4">
                  <Skeleton className="size-10 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-52 max-w-full" /></div>
                  <Skeleton className="h-8 w-20 rounded-full" />
                </div>
              ))}
            </div>
          ) : shownGroups.length === 0 ? (
            <div className="page-frame page-frame-body">
              <p className="text-sm text-muted-foreground">{t(tab === 'mine' ? 'groups.mine.empty' : 'groups.explore.empty')}</p>
              {tab === 'mine' && groups.length > 0 && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setTab('explore')}>{t('groups.mine.browse')}</Button>}
            </div>
          ) : (
            <div aria-busy={loading} className="page-frame page-frame-list">
              {shownGroups.map((group) => (
                <article key={group.id} className="person-row">
                  <span className="person-row-avatar group-row-mark" aria-hidden="true">
                    <Users className="size-4" />
                  </span>

                  <span className="person-row-identity">
                    <span className="person-row-name">{group.name}</span>
                    <span className="person-row-role">{t('groups.members', { count: group.member_count || 0 })}</span>
                  </span>

                  <span className="person-row-actions">
                    {isManager(group) && group.pending_count > 0 && (
                      <Button type="button" size="sm" variant="outline" aria-haspopup="dialog"
                        aria-label={`${group.name} · ${t('groups.requests', { count: group.pending_count })}`}
                        onClick={() => openReview(group)}
                      >
                        {t('groups.requests', { count: group.pending_count })}
                      </Button>
                    )}
                    {group.joined && (
                      <Button variant="ghost" size="sm"
                        type="button"
                        onClick={() => navigate(groupPath(group))}
                      >
                        {t('groups.chat')}
                      </Button>
                    )}
                    {(isManager(group) || !group.is_owner) && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('groups.info')} title={t('groups.info')} onClick={() => setGroupActionsTarget(group)}><Ellipsis aria-hidden="true" /></Button>}
                  </span>
                  {!group.joined && group.join_status && <span className="person-row-detail text-sm text-muted-foreground">{t(`groups.joinStatus.${group.join_status}`)}</span>}
                </article>
              ))}
            </div>
          )}
      </div>

      <Dialog open={createOpen} onOpenChange={open => { if (!saving) setCreateOpen(open); }}>
        <DialogContent mobilePage>
          <DialogHeader>
            <DialogTitle>{t('groups.create.title')}</DialogTitle>
            <DialogDescription>{t('groups.create.description')}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); createGroup(); }}>
            <div>
              <label className="label" htmlFor="group-name">{t('groups.create.name')}</label>
              <input id="group-name" autoFocus className="input text-sm" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder={t('groups.create.namePlaceholder')} />
            </div>
            <div>
              <label className="label" htmlFor="group-description">{t('groups.create.descriptionLabel')}</label>
              <input id="group-description" className="input text-sm" maxLength={160} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('groups.create.descriptionPlaceholder')} />
            </div>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <DialogFooter>
              <Button type="submit" disabled={saving || name.trim().length < 2}>{saving ? t('groups.saving') : t('groups.create.submit')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!groupActionsTarget} onOpenChange={open => { if (!open && !saving) setGroupActionsTarget(null); }}>
        <DialogContent mobilePage>
          <DialogHeader>
            <DialogTitle>{groupActionsTarget?.name}</DialogTitle>
            <DialogDescription>{groupActionsTarget?.description || t('groups.members', { count: groupActionsTarget?.member_count || 0 })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {isManager(groupActionsTarget) && <Button type="button" variant="outline" onClick={() => { setGroupActionsTarget(null); setManageTarget(groupActionsTarget); setMemberSearch(''); setManageError(''); }}>{t('groups.manageMembers')}</Button>}
            {!groupActionsTarget?.is_owner && <Button type="button" variant={groupActionsTarget?.joined ? 'danger' : 'outline'} disabled={saving} onClick={() => { const target = groupActionsTarget; setGroupActionsTarget(null); toggleMembership(target); }}>{groupActionsTarget?.joined ? t('groups.leave') : groupActionsTarget?.join_status === 'pending' ? t('groups.withdraw') : t('groups.requestJoin')}</Button>}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!joinTarget} onOpenChange={open => { if (!open && !saving) setJoinTarget(null); }}>
        <DialogContent mobilePage>
          <DialogHeader><DialogTitle>{t('groups.requestJoin')} · {joinTarget?.name}</DialogTitle><DialogDescription>{t('groups.joinDescription')}</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={requestJoin}>
            <label htmlFor="group-reason" className="label">{t('groups.reason')}</label>
            <textarea id="group-reason" autoFocus className="input min-h-24" value={reason} maxLength={500} onChange={event => setReason(event.target.value)} required />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="submit" disabled={saving || !reason.trim()}>{saving ? t('groups.saving') : t('groups.sendRequest')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reviewTarget} onOpenChange={open => { if (!open && !saving) closeReview(); }}>
        <DialogContent mobilePage>
          <div ref={reviewHeader}>
            <DialogHeader><DialogTitle>{reviewTarget?.name}</DialogTitle><DialogDescription>{t('groups.reviewDescription')}</DialogDescription></DialogHeader>
          </div>
          {reviewState === 'loading' && <p role="status">{t('common.loading')}</p>}
          {(reviewState === 'error' || reviewState === 'retrying') && <div className="grid justify-items-start gap-2">
            {reviewState === 'retrying' ? <p role="status">{t('common.loading')}</p>
              : <p role="alert" className="text-sm text-destructive">{t('groups.reviewLoadError')}</p>}
            <Button type="button" variant="outline" size="sm" className="min-h-11 aria-disabled:opacity-60"
              aria-disabled={reviewState === 'retrying'} onClick={() => void loadRequests(reviewTarget, true)}>
              {t('groups.reviewRetry')}
            </Button>
          </div>}
          {reviewState === 'ready' && requests.length === 0 && <p role="status">{t('groups.noRequests')}</p>}
          {reviewState === 'ready' && requests.map(request => (
            <article key={request.user_id} className="grid gap-2 py-3">
              <strong>{request.name}</strong><p className="whitespace-pre-wrap text-sm">{request.reason}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={saving} onClick={() => reviewRequest(request, true)}>{t('groups.approve')}</Button>
                <Button variant="outline" disabled={saving} onClick={() => reviewRequest(request, false)}>{t('groups.decline')}</Button>
                <span className="ml-auto text-xs text-muted-foreground">{requestExpiryLabel(request.expires_at, t)}</span>
              </div>
            </article>
          ))}
          {reviewError && <p role="alert" className="text-sm text-destructive">{reviewError}</p>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!manageTarget} onOpenChange={open => { if (!open) setManageTarget(null); }}>
        <DialogContent mobilePage>
          <DialogHeader><DialogTitle>{t('groups.manageMembers')} · {manageTarget?.name}</DialogTitle><DialogDescription>{t('groups.manageDescription')}</DialogDescription></DialogHeader>
          <label className="label" htmlFor="group-member-search">{t('groups.findMember')}</label>
          <input id="group-member-search" className="input text-sm" value={memberSearch} maxLength={80} onChange={event => setMemberSearch(event.target.value)} placeholder={t('groups.findMemberPlaceholder')} />
          {manageLoading ? <p role="status">{t('common.loading')}</p> : <>
            {memberSearch.trim().length >= 2 && <section className="group-roster-list grid max-h-40 gap-2 overflow-y-auto" aria-label={t('groups.searchResults')}>
              {roster.candidates.map(person => <div key={person.id} className="group-roster-row"><span>{person.name}</span><Button type="button" size="sm" disabled={manageSaving} onClick={() => changeMember(person, true)}>{t('groups.addMember')}</Button></div>)}
              {roster.candidates.length === 0 && <p className="text-sm text-muted-foreground">{t('groups.noCandidates')}</p>}
            </section>}
            <section className="group-roster-list grid max-h-64 gap-2 overflow-y-auto" aria-label={t('groups.members', { count: roster.members.length })}>
              <p className="label-meta">{t('groups.members', { count: roster.members.length })}</p>
              {roster.members.map(member => <div key={member.id} className="group-roster-row border-b py-2">
                <span>{member.name}{member.is_owner && <small className="ml-2 text-muted-foreground">{t('groups.owner')}</small>}{member.is_admin && <small className="ml-2 text-muted-foreground">{t('groups.admin')}</small>}</span>
                {!member.is_owner && <span className="group-roster-actions flex items-center gap-1">
                  {roster.can_manage_admins && <Button type="button" variant="ghost" size="sm" disabled={manageSaving} onClick={() => changeAdmin(member, !member.is_admin)}>{t(member.is_admin ? 'groups.removeAdmin' : 'groups.makeAdmin')}</Button>}
                  {(!member.is_admin || roster.can_manage_admins) && <Button type="button" variant="ghost" size="sm" disabled={manageSaving} onClick={() => changeMember(member, false)}>{t('groups.removeMember')}</Button>}
                </span>}
              </div>)}
            </section>
          </>}
          {manageError && <p role="alert" className="text-sm text-destructive">{manageError}</p>}
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </PageShell>
  );
}
