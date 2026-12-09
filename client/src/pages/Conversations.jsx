import { errorMessage } from '../lib/errors.mjs';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ArrowUp, CalendarClock, CalendarPlus, ChevronDown, ChevronLeft, CircleCheck, CircleX, Info, ListFilter, MessageCircle, MessageSquareText, NotebookPen, Pencil, Plus, Trash2, UserRound, UsersRound } from 'lucide-react';
import api from '../api/index.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useT } from '../i18n/index.jsx';
import { Field } from '../components/ui/field.jsx';
import { formatChatClock, formatDayTime } from '../lib/utils.js';
import { Button, ButtonLink } from '../components/ui/button.jsx';
import { ActionMenu } from '../components/ui/action-menu.jsx';
import { Avatar, AvatarFallback } from '../components/ui/avatar.jsx';
import { Skeleton } from '../components/ui/skeleton.jsx';
import IcsDownloadButton from '../components/IcsDownloadButton.jsx';
import MeetingFeedback from '../components/MeetingFeedback.jsx';
import { MobileDetail } from '../components/MobileDetail.jsx';
import { MobileNavigationButton, usePhoneLayout } from '../components/MobileNavigation.jsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog.jsx';
import { useConfirm } from '../components/ui/confirm.jsx';
import { cn } from '@/lib/utils';
import { supabase } from '../lib/supabase.js';
import { CONVERSATION_FILTERS as FILTERS, canCompleteMeeting, conversationListItems, conversationState as rowState, peerConversationState, isExpired, needsMeetingReflection, requestText, clearSentDraft, conversationThreads, peerConversationSessions, conversationUnreadCount, supportsPeerConversationHistory, threadReflectionSession, sessionJourney, sessionJourneyStep } from '../lib/conversations.mjs';
import { homeCopy } from '../components/demo/homeCopy.js';
import SessionRequestModal from '../components/SessionRequestModal.jsx';
import TimeSlotSelect from '../components/TimeSlotSelect.jsx';
import { groupPath, sessionPath } from '../lib/conversationLinks.mjs';
import { beginPendingMessage, finishPendingMessage, pendingDrafts, pendingMessage } from '../lib/pendingMessage.mjs';

// A person's circle carries the state of the conversation, in the same
// colours as the Home counters: Needs you, Waiting, Scheduled, Past.
const STATE_FILL = {
  needs: 'var(--status-attention-bg)',
  waiting: 'var(--status-waiting-bg)',
  scheduled: 'var(--status-scheduled-bg)',
  past: 'var(--status-closed-bg)',
  closed: 'var(--status-closed-bg)',
};

function initials(name = '') {
  return name.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
}

function otherPerson(session, viewerId) {
  return session.mentor_id === viewerId ? session.mentee : session.mentor;
}

function expiryInDays(value) {
  const remaining = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(remaining)) return 0;
  return Math.max(0, Math.ceil(remaining / 86_400_000));
}

function expiryLabel(days, t) {
  if (days === 0) return t('conversations.expiresToday');
  if (days === 1) return t('conversations.expiresOneDay');
  return t('conversations.expiresIn', { days });
}

function statusLabel(session, t) {
  return isExpired(session) ? t('conversations.status.expired') : t(`conversations.status.${session.status}`, session.status);
}

// Short enough to sit inline beside the name.
function stateLabel(session, state, t, lang) {
  const stage = sessionJourney(session);
  if (stage === 'request_received') return t('conversations.journey.requestReceivedShort');
  if (stage === 'request_sent') return t('conversations.journey.requestSentShort');
  if (stage === 'agree_time') return t('conversations.journey.agreeTimeShort');
  if (stage === 'reflect') return t('conversations.state.markComplete');
  if (stage === 'waiting_for_other_reflection') return t('conversations.journey.waitingReflectionShort');
  if (stage === 'complete') return t('conversations.journey.completeShort');
  if (state === 'needs') {
    return t('conversations.filter.needsYou');
  }
  if (state === 'waiting') return t('conversations.state.awaitingReply');
  if (state === 'scheduled') return formatDayTime(session.scheduled_at, lang);
  return statusLabel(session, t);
}

function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function chatDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function appendMessage(current, row) {
  return current.some((item) => item.id === row.id) ? current : [...current, row].sort((a, b) => a.id - b.id);
}

function mergeLatestMessages(current, latest) {
  const existing = new Set(current.map((item) => item.id));
  const missing = latest.filter((item) => !existing.has(item.id));
  return missing.length ? [...current, ...missing].sort((a, b) => a.id - b.id) : current;
}

function timelineEvent(message, t) {
  if (message.body === 'Request withdrawn.' || message.body === 'Meeting cancelled.') {
    return { title: t('conversations.status.cancelled'), icon: CircleX };
  }
  if (message.body === 'Request declined.') return { title: t('conversations.status.declined'), icon: CircleX };
  if (message.body === 'Request accepted.') return { title: t('conversations.status.scheduled'), icon: CircleCheck };
  if (message.body === 'Request details updated.') return { title: t('conversations.action.requestUpdated'), icon: Info };
  if (message.body === 'Session completed.') return { title: t('conversations.status.completed'), icon: CircleCheck };
  return { title: message.body, icon: Info };
}

function sessionPreview(session, t) {
  const source = !session.latest_message
    ? requestText(session.title, t('conversations.requestTitle'))
    : session.latest_message_kind === 'system'
      ? timelineEvent({ body: session.latest_message }, t).title
      : session.latest_message;
  const singleLine = String(source || '').replace(/\s+/g, ' ').trim();
  return singleLine.length > 84 ? `${singleLine.slice(0, 81).trimEnd()}…` : singleLine;
}

const compactMeetingStages = new Set(['meeting_set', 'waiting_for_other_reflection', 'complete', 'cancelled']);

function SessionLifecycleCard({ session, olderReflection, peerName, canRequestAgain, onAccept, onDecline, onEdit, onWithdraw, onCancel, onSchedule, onNewRequest, onSaved, busy, scheduleOpen, scheduledAt, setScheduledAt, saveSchedule, cancelSchedule, savingSchedule, t, lang }) {
  const stage = sessionJourney(session);
  const [expanded, setExpanded] = useState(false);
  const compact = compactMeetingStages.has(stage);
  const detailsVisible = expanded || scheduleOpen;
  const detailsId = `meeting-details-${session.id}`;
  const step = sessionJourneyStep(stage);
  const time = session.scheduled_at ? formatDayTime(session.scheduled_at, lang) : '';
  const proposedTimeIsFuture = !!session.scheduled_at && new Date(session.scheduled_at).getTime() > Date.now();
  const titles = {
    request_received: t('conversations.journey.requestReceivedTitle', { name: peerName }),
    request_sent: t('conversations.journey.requestSentTitle', { name: peerName }),
    agree_time: t('conversations.journey.agreeTimeTitle'),
    meeting_set: t('conversations.journey.meetingSetTitle', { date: time }),
    reflect: t(olderReflection ? 'conversations.journey.earlierReflectionTitle' : 'conversations.journey.reflectTitle'),
    waiting_for_other_reflection: t('conversations.journey.waitingReflectionTitle'),
    complete: t('conversations.journey.completeTitle'),
  };
  const descriptions = {
    request_received: proposedTimeIsFuture
      ? t('conversations.journey.requestReceivedWithTime', { date: time })
      : t('conversations.journey.requestReceivedBody'),
    request_sent: proposedTimeIsFuture
      ? t('conversations.journey.requestSentWithTime', { date: time })
      : t('conversations.journey.requestSentBody'),
    agree_time: t('conversations.journey.agreeTimeBody'),
    meeting_set: t('conversations.journey.meetingSetBody'),
    reflect: t('conversations.journey.reflectBody'),
    waiting_for_other_reflection: t('conversations.journey.waitingReflectionBody'),
    complete: t('conversations.journey.completeBody'),
    expired: t('conversations.journey.expiredBody'),
    declined: t('conversations.journey.declinedBody'),
    cancelled: t('conversations.journey.cancelledBody'),
  };
  return (
    <section className={cn('conversation-lifecycle-card', `is-${stage}`, compact && 'is-compact')} aria-label={t('conversations.statusLabel')} aria-live="polite" data-testid="meeting-next-step">
      {compact && <button
        type="button" className="conversation-status-summary" aria-expanded={detailsVisible}
        aria-controls={detailsId} onClick={() => {
          if (scheduleOpen) cancelSchedule();
          setExpanded(!detailsVisible);
        }}
      >
        <span aria-hidden="true" className="conversation-status-icon">{stage === 'cancelled' ? <CircleX /> : <CircleCheck />}</span>
        <strong>{titles[stage] || statusLabel(session, t)}</strong>
        <ChevronDown className="conversation-status-chevron" aria-hidden="true" />
      </button>}
      <div className="conversation-lifecycle-details" id={detailsId} hidden={compact && !detailsVisible}>
      <div className="conversation-lifecycle-copy">
        {step && <span className="conversation-lifecycle-step">{t('conversations.journey.step', { step })}</span>}
        {!compact && <strong>{titles[stage] || statusLabel(session, t)}</strong>}
        <span>{descriptions[stage] || t('conversations.journey.closedBody')}</span>
      </div>
      <div className="conversation-lifecycle-actions">
        {stage === 'request_received' && <><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDecline}>{t('conversations.decline')}</Button><Button type="button" size="sm" disabled={busy} onClick={onAccept}>{t(proposedTimeIsFuture ? 'conversations.journey.acceptTime' : 'conversations.accept')}</Button></>}
        {stage === 'request_sent' && <><Button type="button" variant="outline" size="sm" disabled={busy} onClick={onEdit}>{t('conversations.editRequest')}</Button><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onWithdraw}>{t('conversations.withdraw')}</Button></>}
        {stage === 'agree_time' && <Button type="button" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.journey.setTime')}</Button>}
        {stage === 'meeting_set' && <><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>{t('conversations.journey.cancelMeeting')}</Button><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onSchedule}>{t('conversations.reschedule')}</Button><IcsDownloadButton sessionId={session.id} session={session} meetingUrl={session.meeting_url} label={t('components.ics.addToCalendar')} /></>}
        {stage === 'reflect' && <>{!session.mentor_completed_at && !session.mentee_completed_at && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>{t('conversations.journey.didNotMeet')}</Button>}<MeetingFeedback session={session} onSaved={onSaved} actionLabel={t('components.meeting.reflectNow')} actionClassName="conversation-reflection-button" /></>}
        {['waiting_for_other_reflection', 'complete'].includes(stage) && <MeetingFeedback session={session} onSaved={onSaved} actionLabel={t('components.meeting.edit')} />}
        {['expired', 'declined', 'cancelled', 'complete'].includes(stage) && session.isMentee && canRequestAgain && <Button type="button" size="sm" onClick={onNewRequest}>{t('conversations.newRequest')}</Button>}
      </div>
      {scheduleOpen && ['agree_time', 'meeting_set'].includes(stage) && <div className="conversation-lifecycle-scheduler" aria-label={t('conversations.journey.setTime')}>
        <p>{t('conversations.journey.scheduleBody')}</p>
        <div className="conversation-lifecycle-scheduler-fields">
          <Field label={t('conversations.newTime')} type="date" value={scheduledAt.slice(0, 10)} min={localDateTime(new Date(Date.now() + 3600000)).slice(0, 10)} onChange={event => setScheduledAt(`${event.target.value}T${scheduledAt.slice(11, 16) || '14:00'}`)} />
          <TimeSlotSelect label={t('components.sessionRequest.time')} value={scheduledAt} min={localDateTime(new Date(Date.now() + 3600000))} onChange={setScheduledAt} />
        </div>
        <div className="conversation-lifecycle-scheduler-actions"><Button type="button" size="sm" onClick={saveSchedule} disabled={!scheduledAt || savingSchedule}>{t(savingSchedule ? 'components.meeting.saving' : 'conversations.journey.confirmTime')}</Button><Button type="button" size="sm" variant="ghost" disabled={savingSchedule} onClick={cancelSchedule}>{t('common.cancel')}</Button></div>
      </div>}
      </div>
    </section>
  );
}

export default function Conversations() {
  const { user, unreadCounts, refreshPendingAcceptances, refreshUnreadCounts } = useAuth();
  const { t, lang } = useT();
  const [confirm, confirmDialog] = useConfirm();
  const navigate = useNavigate();
  const { sessionToken, groupToken } = useParams();
  const copy = homeCopy(lang);
  const [params, setParams] = useSearchParams();
  const querySessionId = Number(params.get('session')) || null;
  const queryGroupId = Number(params.get('group')) || null;
  const [sessions, setSessions] = useState([]);
  const [groups, setGroups] = useState([]);
  const requestedSession = sessionToken ? sessions.find(session => session.route_token === sessionToken) : sessions.find(session => session.id === querySessionId);
  const selectedConversationSessions = peerConversationSessions(sessions, requestedSession, user?.id);
  const selectedId = selectedConversationSessions[0]?.id || requestedSession?.id || null;
  const selectedGroupId = groupToken ? groups.find(group => group.route_token === groupToken)?.id : queryGroupId;
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const phone = usePhoneLayout();
  const filterTrigger = useRef(null);
  const filter = FILTERS.some(option => option.key === params.get('filter')) ? params.get('filter') : 'all';
  // A thread opened by its own link lives in the path, so leaving it means going
  // back to the list; the filter keeps the list from reopening the first chat.
  function closeThread() {
    if (sessionToken || groupToken) navigate(`/conversations?filter=${filter}`);
    else setParams({ filter });
  }
  function selectThread(key, id) {
    const item = key === 'session' ? sessions.find(session => session.id === id) : groups.find(group => group.id === id);
    if (item?.route_token) {
      navigate(key === 'session' ? sessionPath(item) : groupPath(item));
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('session'); next.delete('group');
    next.set(key, String(id));
    setParams(next);
  }
  // One inbox row per person. Individual session records remain intact and are
  // rendered together inside the thread.
  const conversationList = useMemo(() => conversationThreads(sessions, user?.id), [sessions, user?.id]);
  const peerHistoryAvailable = supportsPeerConversationHistory(sessions);
  const visibleItems = useMemo(() => conversationListItems(sessions, groups, filter, user?.id), [sessions, groups, filter, user?.id]);

  const [messages, setMessages] = useState([]);
  const [loadedThreadKey, setLoadedThreadKey] = useState('');
  const messageCacheRef = useRef(new Map());
  const sessionsFetchRef = useRef(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState(() => pendingDrafts(window.sessionStorage, user?.id));
  const [sendingThreads, setSendingThreads] = useState({});
  const pendingSends = useRef(new Set());
  const threadKey = selectedGroupId ? `group:${selectedGroupId}` : selectedId ? `session:${selectedId}` : '';
  const activeThreadRef = useRef(threadKey);
  activeThreadRef.current = threadKey;
  const pageLoading = loading;
  const threadLoading = !!threadKey && loadedThreadKey !== threadKey;
  const showThreadSkeleton = !!threadKey && (loading || !loadedThreadKey);
  const draft = drafts[threadKey] || '';
  const sending = !!sendingThreads[threadKey];
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [newRequestOpen, setNewRequestOpen] = useState(false);
  const [editRequestOpen, setEditRequestOpen] = useState(false);
  const [editRequestDraft, setEditRequestDraft] = useState({ title: '', question: '' });
  const [editRequestSaving, setEditRequestSaving] = useState(false);
  const [reflectionTarget, setReflectionTarget] = useState(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [groupOverviewOpen, setGroupOverviewOpen] = useState(false);
  const [groupMembers, setGroupMembers] = useState([]);
  const [groupMembersLoading, setGroupMembersLoading] = useState(false);
  const [groupMembersError, setGroupMembersError] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const pendingTransition = useRef(false);
  const shellRef = useRef(null);
  const messagesRef = useRef(null);
  const composerRef = useRef(null);
  const preserveScrollRef = useRef(null);
  const scrolledThreadRef = useRef('');
  const senderNamesRef = useRef(new Map());

  const selected = sessions.find((session) => session.id === selectedId) || null;
  const selectedGroup = groups.find((group) => group.id === selectedGroupId) || null;
  const person = selected ? otherPerson(selected, user?.id) : null;
  // One persistent lifecycle card owns the next step for this person. A
  // reflection remains a private action, never a replacement for the composer.
  const reflectionGateSession = selectedGroup ? null : threadReflectionSession(sessions, selected || requestedSession, user?.id);
  const lifecycleSession = reflectionGateSession || selected;
  const showLifecycle = !!lifecycleSession;
  const lifecycleStage = showLifecycle ? sessionJourney(lifecycleSession) : null;
  const compactStatus = !selectedGroup && compactMeetingStages.has(lifecycleStage);
  const reflectionOutstanding = selectedConversationSessions.some(session => needsMeetingReflection(session));
  const canRequestAgain = person?.mentorship_available !== false && !reflectionOutstanding && !selectedConversationSessions.some(session =>
    (session.status === 'pending' && !isExpired(session)) || session.status === 'scheduled');
  const activeRequest = selectedConversationSessions.find(session =>
    (session.status === 'pending' && !isExpired(session)) || session.status === 'scheduled');
  const requestBlockReason = activeRequest
    ? activeRequest.status === 'pending' ? t('conversations.action.requestPending')
      : activeRequest.viewer_completed ? t('conversations.action.waitForOtherReflection')
        : sessionJourney(activeRequest) === 'reflect' ? t('conversations.action.reflectFirst')
          : t('conversations.action.finishMeeting')
    : reflectionOutstanding ? t('conversations.action.reflectFirst')
      : person?.mentorship_available === false ? t('conversations.action.unavailable') : null;
  const canEditRequest = selected?.isMentee && selected.status === 'pending' && !isExpired(selected);
  const canCancelMeeting = selected?.status === 'scheduled' && !selected.mentor_completed_at && !selected.mentee_completed_at;
  const menuReflection = selectedConversationSessions.find(session => canCompleteMeeting(session))
    || selectedConversationSessions.find(session => session.viewer_completed);
  const composerActions = [];
  if (!selectedGroup && selected?.isMentee && person?.id) {
    composerActions.push({ icon: CalendarPlus, label: t('conversations.newRequest'), disabled: !canRequestAgain || !!requestBlockReason, description: requestBlockReason, onSelect: () => setNewRequestOpen(true) });
    composerActions.push({ icon: Pencil, label: t('conversations.editRequest'), disabled: !canEditRequest, description: canEditRequest ? null : t('conversations.action.editPendingOnly'), onSelect: openEditRequest });
    composerActions.push({ icon: CircleX, label: t('conversations.withdraw'), disabled: !canEditRequest, description: canEditRequest ? null : t('conversations.action.withdrawPendingOnly'), onSelect: () => setWithdrawOpen(true), destructive: true });
  }
  if (!selectedGroup && selected && selected.status === 'scheduled') {
    const futureMeeting = !!selected.scheduled_at && new Date(selected.scheduled_at) > new Date();
    composerActions.push({ icon: CircleX, label: t(futureMeeting ? 'conversations.journey.cancelMeeting' : 'conversations.journey.didNotMeet'), disabled: !canCancelMeeting, description: canCancelMeeting ? null : t('conversations.action.alreadyReflected'), onSelect: () => cancelUnheldMeeting(selected.id, futureMeeting), destructive: true });
  }
  if (!selectedGroup && ['agree_time', 'meeting_set'].includes(lifecycleStage)) {
    composerActions.push({
      icon: CalendarClock,
      label: t(lifecycleStage === 'meeting_set' ? 'conversations.reschedule' : 'conversations.journey.setTime'),
      onSelect: () => setScheduleOpen(true),
    });
  }
  if (!selectedGroup && selected) {
    composerActions.push({
      icon: NotebookPen,
      label: t(menuReflection?.viewer_completed ? 'components.meeting.edit' : 'components.meeting.reflectNow'),
      disabled: !menuReflection,
      description: menuReflection ? null : t('conversations.action.reflectAfterMeeting'),
      onSelect: () => setReflectionTarget(menuReflection),
    });
  }
  if (selectedGroup) {
    composerActions.push({ icon: UsersRound, label: t('groups.info'), onSelect: openGroupOverview });
  } else if (selected) {
    composerActions.push({ icon: Info, label: t('conversations.requestDetails'), onSelect: () => setOverviewOpen(true) });
    if (person?.id) {
      composerActions.push({ icon: UserRound, label: t('conversations.profile'), onSelect: () => navigate(`/profile/${person.id}`) });
    }
  }

  async function finishMeetingReflection() {
    await loadSessions();
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  function openEditRequest() {
    if (!canEditRequest) return;
    setEditRequestDraft({ title: selected.title || '', question: selected.pre_session_question || selected.title || '' });
    setEditRequestOpen(true);
  }

  async function saveEditedRequest(event) {
    event.preventDefault();
    if (!canEditRequest || editRequestSaving) return;
    setEditRequestSaving(true);
    try {
      await mutateSession({ edit_request: true, title: editRequestDraft.title.trim(), pre_session_question: editRequestDraft.question.trim() });
      setEditRequestOpen(false);
    } catch (requestError) {
      setError(errorMessage(requestError, t, t('conversations.error')));
    } finally { setEditRequestSaving(false); }
  }

  useEffect(() => {
    setGroupOverviewOpen(false);
    setGroupMembers([]);
    setGroupMembersError(false);
  }, [selectedGroupId]);

  async function openGroupOverview() {
    if (!selectedGroup) return;
    const groupId = selectedGroup.id;
    setGroupOverviewOpen(true);
    setGroupMembersLoading(true);
    setGroupMembersError(false);
    try {
      const { data, error: membersError } = await supabase.from('group_members')
        .select('user_id, role').eq('group_id', groupId);
      if (membersError) throw membersError;
      const members = await Promise.all((data || []).map(async (membership) => {
        if (membership.user_id === user?.id) {
          return { ...membership, name: user.name };
        }
        const { data: profile } = await supabase.rpc('peer_profile', { p_user_id: membership.user_id });
        return { ...membership, name: profile?.name || t('groups.memberUnknown') };
      }));
      if (activeThreadRef.current !== `group:${groupId}`) return;
      setGroupMembers(members.sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || a.name.localeCompare(b.name)));
    } catch {
      if (activeThreadRef.current === `group:${groupId}`) setGroupMembersError(true);
    } finally {
      if (activeThreadRef.current === `group:${groupId}`) setGroupMembersLoading(false);
    }
  }

  async function loadSessions() {
    const requestId = ++sessionsFetchRef.current;
    const response = await api.get('/sessions');
    const next = response.data || [];
    if (requestId === sessionsFetchRef.current) setSessions(next);
    return next;
  }

  async function loadGroups() {
    const response = await api.get('/groups');
    const next = (response.data || []).filter((group) => group.joined);
    setGroups(next);
    return next;
  }

  async function loadMessages(id, before = null, updatePagination = true, replaceOnLoad = false) {
    const query = before ? `?before=${before}` : '';
    const { data } = await api.get(`/sessions/${id}/messages${query}`);
    if (activeThreadRef.current !== `session:${id}`) return;
    const pending = pendingMessage(window.sessionStorage, user?.id, `session:${id}`);
    if (pending && data.messages.some(item => item.client_id === pending.id)) {
      finishPendingMessage(window.sessionStorage, user?.id, `session:${id}`, pending.id);
      setDrafts(items => clearSentDraft(items, `session:${id}`, pending.body));
    }
    if (before) {
      const box = messagesRef.current;
      if (box) preserveScrollRef.current = { mode: 'prepend', height: box.scrollHeight, top: box.scrollTop };
      setMessages((current) => [...data.messages.filter((item) => !current.some((old) => old.id === item.id)), ...current]);
    } else if (replaceOnLoad) {
      setMessages(data.messages);
    } else {
      preserveReadingPosition();
      setMessages((current) => mergeLatestMessages(current, data.messages));
    }
    if (updatePagination) setHasOlder(data.hasMore);
  }

  function preserveReadingPosition() {
    const box = messagesRef.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight > 100) {
      preserveScrollRef.current = { mode: 'stay', top: box.scrollTop };
    }
  }

  async function loadGroupMessages(id, before = null, updatePagination = true, replaceOnLoad = false) {
    const query = before ? `?before=${before}` : '';
    const { data } = await api.get(`/groups/${id}/messages${query}`);
    if (activeThreadRef.current !== `group:${id}`) return;
    const pending = pendingMessage(window.sessionStorage, user?.id, `group:${id}`);
    if (pending && data.messages.some(item => item.client_id === pending.id)) {
      finishPendingMessage(window.sessionStorage, user?.id, `group:${id}`, pending.id);
      setDrafts(items => clearSentDraft(items, `group:${id}`, pending.body));
    }
    data.messages.forEach((item) => senderNamesRef.current.set(item.sender_id, item.sender_name));
    if (before) {
      const box = messagesRef.current;
      if (box) preserveScrollRef.current = { mode: 'prepend', height: box.scrollHeight, top: box.scrollTop };
      setMessages((current) => [...data.messages.filter((item) => !current.some((old) => old.id === item.id)), ...current]);
    } else if (replaceOnLoad) {
      setMessages(data.messages);
    } else {
      preserveReadingPosition();
      setMessages((current) => mergeLatestMessages(current, data.messages));
    }
    if (updatePagination) setHasOlder(data.hasMore);
  }

  async function loadOlderMessages() {
    const oldest = messages[0]?.id;
    if ((!selectedId && !selectedGroupId) || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      if (selectedGroupId) await loadGroupMessages(selectedGroupId, oldest);
      else await loadMessages(selectedId, oldest);
    }
    catch (requestError) { setError(errorMessage(requestError, t, t('conversations.error'))); }
    finally { setLoadingOlder(false); }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([loadSessions(), loadGroups()])
      .then(([nextSessions, nextGroups]) => {
        if (cancelled) return;
        const currentSession = nextSessions.find((item) => item.id === selectedId);
        if (currentSession) {
          if (querySessionId && currentSession.route_token && !params.has('filter')) navigate(sessionPath(currentSession), { replace: true });
          return;
        }
        const currentGroup = nextGroups.find((item) => item.id === selectedGroupId);
        if (currentGroup) {
          if (queryGroupId && currentGroup.route_token && !params.has('filter')) navigate(groupPath(currentGroup), { replace: true });
          return;
        }
        // An explicit link may point to a conversation the viewer removed. Do
        // not silently open a different person's thread in its place.
        if (params.has('filter') || sessionToken || groupToken || params.has('session') || params.has('group')) return;
        if (nextSessions[0]) navigate(sessionPath(nextSessions[0]), { replace: true });
        else if (nextGroups[0]) navigate(groupPath(nextGroups[0]), { replace: true });
        else if (selectedId || selectedGroupId) setParams({}, { replace: true });
      })
      .catch((requestError) => { if (!cancelled) setError(errorMessage(requestError, t, t('conversations.error'))); })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const refreshGroups = () => loadGroups().catch((requestError) => {
      setError(errorMessage(requestError, t, t('conversations.error')));
    });
    const channel = supabase.channel('conversation-group-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, refreshGroups)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members' }, refreshGroups)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, refreshGroups)
      .subscribe();
    window.addEventListener('focus', refreshGroups);
    return () => {
      window.removeEventListener('focus', refreshGroups);
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const refreshSessions = () => loadSessions().catch((requestError) => {
      setError(errorMessage(requestError, t, t('conversations.error')));
    });
    const channel = supabase.channel('conversation-session-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, refreshSessions)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_messages' }, refreshSessions)
      .subscribe();
    window.addEventListener('focus', refreshSessions);
    return () => {
      window.removeEventListener('focus', refreshSessions);
      supabase.removeChannel(channel);
    };
  }, []);

  useLayoutEffect(() => {
    setHasOlder(false);
    const nextThreadKey = selectedGroupId ? `group:${selectedGroupId}` : selectedId ? `session:${selectedId}` : '';
    const cachedThread = messageCacheRef.current.get(nextThreadKey);
    if (cachedThread) {
      setMessages(cachedThread.messages);
      setHasOlder(cachedThread.hasOlder);
      setLoadedThreadKey(nextThreadKey);
    }
  }, [selectedId, selectedGroupId]);

  useEffect(() => {
    if (loadedThreadKey && loadedThreadKey === threadKey) {
      messageCacheRef.current.set(loadedThreadKey, { messages, hasOlder });
    }
  }, [loadedThreadKey, messages, hasOlder, threadKey]);

  useEffect(() => {
    if (selectedGroupId) {
      let cancelled = false;
      const refresh = (initial = false) => loadGroupMessages(selectedGroupId, null, initial, initial)
        .then(() => {
          if (cancelled) return;
          if (initial) setLoadedThreadKey(`group:${selectedGroupId}`);
          return api.post(`/groups/${selectedGroupId}/read`, {}).then(refreshUnreadCounts);
        })
        .catch((requestError) => {
          if (!cancelled) {
            setError(errorMessage(requestError, t, t('conversations.error')));
            if (initial) setLoadedThreadKey(`group:${selectedGroupId}`);
          }
        });
      refresh(true);
      const channel = supabase.channel(`group-${selectedGroupId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `group_id=eq.${selectedGroupId}` }, async ({ new: row }) => {
          let name = row.sender_id === user?.id ? user.name : senderNamesRef.current.get(row.sender_id);
          if (!cancelled) { preserveReadingPosition(); setMessages((current) => appendMessage(current, { ...row, sender_name: name || t('nav.groups') })); }
          if (!name) {
            const { data } = await supabase.rpc('peer_profile', { p_user_id: row.sender_id });
            name = data?.name || t('nav.groups');
            senderNamesRef.current.set(row.sender_id, name);
            if (!cancelled) setMessages((current) => current.map((item) => item.id === row.id ? { ...item, sender_name: name } : item));
          }
          if (row.sender_id !== user?.id) api.post(`/groups/${selectedGroupId}/read`, {}).then(refreshUnreadCounts).catch(() => {});
        })
        .subscribe((status) => { if (status === 'SUBSCRIBED') refresh(); });
      const refreshOnFocus = () => refresh();
      const refreshWhenVisible = () => { if (document.visibilityState === 'visible') refresh(); };
      const poll = window.setInterval(refreshWhenVisible, 12_000);
      window.addEventListener('focus', refreshOnFocus);
      document.addEventListener('visibilitychange', refreshWhenVisible);
      return () => { cancelled = true; window.clearInterval(poll); window.removeEventListener('focus', refreshOnFocus); document.removeEventListener('visibilitychange', refreshWhenVisible); supabase.removeChannel(channel); };
    }
    if (!selectedId) return undefined;
    let cancelled = false;
    const refresh = async (initial = false) => {
      try {
        await loadMessages(selectedId, null, initial, initial);
        if (cancelled) return;
        if (initial) setLoadedThreadKey(`session:${selectedId}`);
        await api.post(`/sessions/${selectedId}/read`, {});
        await refreshUnreadCounts();
      } catch (requestError) {
        if (!cancelled) {
          setError(errorMessage(requestError, t, t('conversations.error')));
          if (initial) setLoadedThreadKey(`session:${selectedId}`);
        }
      }
    };
    refresh(true);
    const channel = supabase.channel(`session-${selectedId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_messages', filter: `session_id=eq.${selectedId}` }, ({ new: row }) => {
        if (cancelled) return;
        preserveReadingPosition();
        setMessages((current) => appendMessage(current, row));
        if (row.sender_id !== user?.id) api.post(`/sessions/${selectedId}/read`, {}).then(refreshUnreadCounts).catch(() => {});
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sessions', filter: `id=eq.${selectedId}` }, () => {
        loadSessions().catch(() => {});
        loadMessages(selectedId, null, false).catch(() => {});
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') refresh(); });
    const refreshOnFocus = () => refresh();
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    const poll = window.setInterval(refreshWhenVisible, 12_000);
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => { cancelled = true; window.clearInterval(poll); window.removeEventListener('focus', refreshOnFocus); document.removeEventListener('visibilitychange', refreshWhenVisible); supabase.removeChannel(channel); };
  }, [selectedId, selectedGroupId]);

  useLayoutEffect(() => {
    const box = messagesRef.current;
    if (box && scrolledThreadRef.current !== threadKey) {
      box.scrollTop = box.scrollHeight;
      scrolledThreadRef.current = threadKey;
      preserveScrollRef.current = null;
      return;
    }
    if (box && preserveScrollRef.current) {
      const { mode, height, top } = preserveScrollRef.current;
      box.scrollTop = mode === 'prepend' ? top + box.scrollHeight - height : top;
      preserveScrollRef.current = null;
    } else if (box) box.scrollTop = box.scrollHeight;
  }, [messages, selectedId, selectedGroupId]);
  useLayoutEffect(() => {
    const field = composerRef.current;
    if (!field) return;
    const box = messagesRef.current;
    const wasNearBottom = box && box.scrollHeight - box.clientHeight - box.scrollTop <= 32;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
    if (wasNearBottom) box.scrollTop = box.scrollHeight;
  }, [draft, threadKey]);
  // On iOS the software keyboard normally shrinks the visual viewport, not
  // the layout viewport. Resize only this thread and preserve the reader's spot.
  useEffect(() => {
    const viewport = window.visualViewport;
    const narrow = window.matchMedia('(max-width: 700px)');
    const shell = shellRef.current;
    if (!viewport || !shell) return;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const typing = narrow.matches && composerRef.current && document.activeElement === composerRef.current;
        const snapToKeyboard = typing && viewport.scale === 1 && Math.max(window.innerHeight, document.documentElement.clientHeight) - viewport.height > 100;
        const box = messagesRef.current;
        const wasNearBottom = box && box.scrollHeight - box.clientHeight - box.scrollTop <= 32;
        if (snapToKeyboard) {
          shell.style.setProperty('--chat-visual-height', `${viewport.height}px`);
          shell.style.setProperty('--chat-visual-top', `${Math.max(0, viewport.offsetTop)}px`);
          shell.dataset.keyboard = 'open';
        } else {
          shell.style.removeProperty('--chat-visual-height');
          shell.style.removeProperty('--chat-visual-top');
          delete shell.dataset.keyboard;
        }
        if (wasNearBottom) box.scrollTop = box.scrollHeight;
      });
    };
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    narrow.addEventListener('change', sync);
    shell.addEventListener('focusin', sync);
    shell.addEventListener('focusout', sync);
    sync();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      narrow.removeEventListener('change', sync);
      shell.removeEventListener('focusin', sync);
      shell.removeEventListener('focusout', sync);
      shell.style.removeProperty('--chat-visual-height');
      shell.style.removeProperty('--chat-visual-top');
      delete shell.dataset.keyboard;
    };
  }, [threadKey]);

  useEffect(() => {
    setOverviewOpen(false);
    setWithdrawOpen(false);
    setNewRequestOpen(false);
    setEditRequestOpen(false);
    setReflectionTarget(null);
  }, [threadKey]);
  useEffect(() => {
    if (selectedGroupId) return;
    setScheduleOpen(false);
    setScheduledAt(localDateTime(selected?.scheduled_at));
  }, [selectedId, selectedGroupId, selected?.scheduled_at]);

  useEffect(() => {
    if (!selected?.isMentee || selected.status !== 'scheduled' || selected.mentee_acknowledged_at) return;
    api.post(`/sessions/${selected.id}/acknowledge`, {})
      .then(() => refreshPendingAcceptances())
      .then(() => loadSessions())
      .catch(() => {});
  }, [selected?.id, selected?.status, selected?.mentee_acknowledged_at]);

  async function mutateSession(body, targetSessionId = selected?.id) {
    if (pendingTransition.current || !targetSessionId) return;
    pendingTransition.current = true;
    setTransitioning(true);
    setError('');
    try {
      const sessionId = targetSessionId;
      const response = await api.put(`/sessions/${sessionId}`, body);
      setSessions((items) => items.map((item) => item.id === sessionId ? response.data : item));
      preserveScrollRef.current = null;
      loadMessages(sessionId, null, false).catch(() => {});
      loadSessions().catch(() => {});
      if (body.status === 'scheduled') Promise.resolve(refreshPendingAcceptances?.()).catch(() => {});
      if (['cancelled', 'declined'].includes(body.status) && !['all', 'past'].includes(filter)) {
        const next = new URLSearchParams(params);
        next.set('filter', 'past');
        setParams(next, { replace: true });
      }
      if (response.data.calendarSyncWarning) setError(t('conversations.calendarSyncWarning'));
    } finally {
      pendingTransition.current = false;
      setTransitioning(false);
    }
  }

  async function cancelUnheldMeeting(sessionId, future = false) {
    if (!(await confirm({
      title: t(future ? 'conversations.journey.cancelMeetingConfirm' : 'conversations.journey.didNotMeetConfirm'),
      description: t(future ? 'conversations.journey.cancelMeetingConfirmBody' : 'conversations.journey.didNotMeetConfirmBody'),
      confirmLabel: t(future ? 'conversations.journey.cancelMeeting' : 'conversations.journey.markNotHeld'),
      cancelLabel: t('conversations.journey.keepMeeting'),
    }))) return;
    try { await mutateSession({ status: 'cancelled' }, sessionId); }
    catch (requestError) { setError(errorMessage(requestError, t, t('conversations.error'))); }
  }

  async function withdrawRequest() {
    if (withdrawing) return;
    setWithdrawing(true);
    try {
      await mutateSession({ status: 'cancelled' });
      setWithdrawOpen(false);
    }
    catch (requestError) { setError(errorMessage(requestError, t, t('conversations.error'))); }
    finally { setWithdrawing(false); }
  }

  async function toggleArchive() {
    if (!selected || archiving) return;
    const archived = !selected.conversation_archived;
    setArchiving(true);
    setError('');
    try {
      await api.post(`/sessions/${selected.id}/archive`, { archived });
      await loadSessions();
      navigate(archived ? '/conversations?filter=archived' : sessionPath(selected));
    } catch (requestError) {
      setError(errorMessage(requestError, t, t('conversations.error')));
    } finally { setArchiving(false); }
  }

  async function deleteConversation() {
    if (!selected || deleting) return;
    if (!(await confirm(t('conversations.deleteConfirm')))) return;
    setDeleting(true);
    setError('');
    try {
      await api.delete(`/sessions/${selected.id}/delete`);
      await loadSessions();
      closeThread();
    } catch (requestError) {
      setError(errorMessage(requestError, t, t('conversations.error')));
    } finally { setDeleting(false); }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const body = draft.trim();
    const key = threadKey;
    const sentDraft = draft;
    const endpoint = selectedGroup ? `/groups/${selectedGroup.id}/messages` : selected ? `/sessions/${selected.id}/messages` : null;
    if (!body || !endpoint || pendingSends.current.has(key)) return;
    pendingSends.current.add(key);
    const clientId = beginPendingMessage(window.sessionStorage, user?.id, key, body);
    setSendingThreads(items => ({ ...items, [key]: true }));
    setError('');
    try {
      const response = await api.post(endpoint, { body, client_id: clientId });
      finishPendingMessage(window.sessionStorage, user?.id, key, clientId);
      if (activeThreadRef.current === key) {
        preserveScrollRef.current = null;
        setMessages(items => appendMessage(items, response.data));
      }
      setDrafts(items => clearSentDraft(items, key, sentDraft));
      if (selected) loadSessions().catch(() => {});
      if (selectedGroup) loadGroups().catch(() => {});
    } catch (requestError) {
      if (activeThreadRef.current === key) setError(errorMessage(requestError, t, t('conversations.error')));
    } finally {
      pendingSends.current.delete(key);
      setSendingThreads(items => { const next = { ...items }; delete next[key]; return next; });
    }
  }

  async function saveSchedule() {
    if (!scheduledAt) return;
    if (new Date(scheduledAt).getTime() < Date.now() + 60 * 60 * 1000) { setError(t('components.sessionRequest.step3Invalid')); return; }
    setSavingSchedule(true);
    try {
      await mutateSession({ scheduled_at: new Date(scheduledAt).toISOString() });
      setScheduleOpen(false);
    } catch (requestError) {
      setError(errorMessage(requestError, t, t('conversations.error')));
    } finally { setSavingSchedule(false); }
  }

  const timelineItems = selected
    ? [
        ...selectedConversationSessions.map(session => ({ id: `request-${session.id}`, kind: 'request-card', created_at: session.created_at, session })),
        ...messages.filter(message => message.kind !== 'request'),
      ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || String(a.id).localeCompare(String(b.id)))
    : messages.filter(message => message.kind !== 'request');
  const dayFormatter = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const primaryFilters = ['all', 'needs'];
  const visibleFilters = FILTERS.filter(option => phone
    ? ['all', primaryFilters.includes(filter) ? 'needs' : filter].includes(option.key)
    : primaryFilters.includes(option.key) || showMoreFilters || option.key === filter);
  function filterButton(option) {
    const count = option.key === 'all'
      ? conversationList.filter(session => option.match(rowState(session), session)).length + groups.length
      : option.key === 'groups' ? groups.length
        : conversationList.filter(session => option.match(peerConversationState(sessions, session, user?.id), session)).length;
    return <Button key={option.key} type="button" variant="ghost" size="sm" className="filter-control"
      aria-pressed={filter === option.key} onClick={() => { setParams({ filter: option.key }); if (phone) setShowMoreFilters(false); }}>
      {t(option.label)}<span className="conversation-filter-count">{count}</span>
    </Button>;
  }

  const lifecycleCard = !selectedGroup && showLifecycle ? (
    <SessionLifecycleCard key={`${lifecycleSession.id}:${lifecycleStage}`}
                session={lifecycleSession} olderReflection={!!reflectionGateSession && reflectionGateSession.id !== selected?.id} peerName={person?.name || ''} canRequestAgain={canRequestAgain} busy={transitioning}
                onAccept={() => mutateSession({ status: 'scheduled' }).catch(() => setError(t('conversations.error')))}
                onDecline={() => mutateSession({ status: 'declined' }).catch(() => setError(t('conversations.error')))}
                onEdit={openEditRequest}
                onWithdraw={() => setWithdrawOpen(true)}
                onCancel={() => cancelUnheldMeeting(lifecycleSession.id, sessionJourney(lifecycleSession) === 'meeting_set')}
                onSchedule={() => setScheduleOpen(true)}
                onNewRequest={() => setNewRequestOpen(true)}
                onSaved={finishMeetingReflection} scheduleOpen={scheduleOpen} scheduledAt={scheduledAt} setScheduledAt={setScheduledAt} saveSchedule={saveSchedule} cancelSchedule={() => setScheduleOpen(false)} savingSchedule={savingSchedule} t={t} lang={lang}
              />
  ) : null;

  return (
    <section ref={shellRef} className={cn('conversations-shell', (selectedId || selectedGroupId) && 'has-selection')}>
      <aside className="conversation-list" aria-label={t('conversations.title')}>
        <header>
          <MobileNavigationButton />
          <div className="conversation-list-heading"><h1>{t('conversations.title')}</h1>{pageLoading ? <Skeleton className="h-5 w-8 rounded-full" /> : <span className="conversation-list-count">{conversationList.filter(session => !session.conversation_archived).length + groups.length}</span>}</div>
          {phone && !pageLoading && (conversationList.length > 0 || groups.length > 0) && <Button ref={filterTrigger} type="button" variant="ghost" size="icon" className="conversation-mobile-filter"
            aria-label={t('conversations.filter.more')} aria-haspopup="dialog" onClick={() => setShowMoreFilters(true)}><ListFilter aria-hidden="true" /></Button>}
        </header>
        <div className="conversation-list-content">
        {pageLoading ? (
          <div className="conversation-filters conversation-filters-skeleton" aria-hidden="true">
            {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-10 rounded-full" />)}
          </div>
        ) : (conversationList.length > 0 || groups.length > 0) && (
          <div id="conversation-list-filters" className="conversation-filters" role="group" aria-label={t('conversations.filter.label')}>
            {visibleFilters.map(filterButton)}
            {!phone && <Button type="button" variant="ghost" size="sm" className="filter-control conversation-more-filter" aria-expanded={showMoreFilters} onClick={() => setShowMoreFilters(current => !current)}>
              {t(showMoreFilters ? 'conversations.filter.less' : 'conversations.filter.more')}
            </Button>}
          </div>
        )}
        {phone && <MobileDetail title={t('conversations.filter.label')} open={showMoreFilters} onOpenChange={setShowMoreFilters} finalFocus={filterTrigger}>
          <div className="mobile-filter-list">{FILTERS.map(filterButton)}</div>
        </MobileDetail>}
        <div id="conversation-list-chats" className="conversation-list-scroll" aria-busy={pageLoading}>
        {pageLoading ? (
          <div className="conversation-list-skeleton" role="status" aria-label={t('common.loading')}>
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index} className="conversation-list-skeleton-row">
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <span className="conversation-list-skeleton-copy"><Skeleton className="h-3.5 w-2/3" /><Skeleton className="h-3 w-5/6" /></span>
                <Skeleton className="h-4 w-12 rounded-full" />
              </div>
            ))}
          </div>
        ) : conversationList.length === 0 && groups.length === 0 ? (
          <div className="conversation-empty">
            <MessageCircle />
            <strong>{t('conversations.emptyTitle')}</strong>
            <p>{t('conversations.emptyBody')}</p>
            <Link to="/explorer">{t('conversations.findPeople')}</Link>
          </div>
        ) : <>
          {visibleItems.map((item) => {
            if (item.kind === 'group') {
              const group = item.data;
              const unreadCount = unreadCounts.groupMessages[group.id] || 0;
              return (
                <button key={`group-${group.id}`} type="button" onClick={() => selectThread('group', group.id)} className={cn('conversation-list-item', group.id === selectedGroupId && 'is-active')}>
                  <Avatar className="size-9"><AvatarFallback className="text-secondary-foreground"><UsersRound className="size-4" /></AvatarFallback></Avatar>
                  <span className="min-w-0">
                    <span className="conversation-list-top"><strong>{group.name}</strong></span>
                    <small>{group.latest_message ? sessionPreview({ latest_message: group.latest_message }, t) : t('nav.groups')}</small>
                  </span>
                  {unreadCount > 0 && <span className="conversation-unread-badge" aria-label={t('conversations.unreadCount', { count: unreadCount })}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
                </button>
              );
            }
            const session = item.data;
            const peer = otherPerson(session, user?.id);
            const threadSessions = peerConversationSessions(sessions, session, user?.id);
            const state = peerConversationState(sessions, session, user?.id);
            const reflectionSession = threadReflectionSession(sessions, session, user?.id);
            const unreadCount = conversationUnreadCount(threadSessions, unreadCounts.sessionMessages);
            return (
            <button key={session.id} type="button" onClick={() => selectThread('session', session.id)} className={cn('conversation-list-item', session.id === selectedId && 'is-active')}>
              <Avatar className="size-9"><AvatarFallback style={{ backgroundColor: STATE_FILL[state] }}>{initials(peer?.name)}</AvatarFallback></Avatar>
              <span className="min-w-0">
                {/* Who, what state, when — the scannable line. */}
                <span className="conversation-list-top">
                  <strong>{peer?.name}</strong>
                  <em
                    className={`conversation-state ${reflectionSession ? 'is-reflection' : `is-${state}`}`}
                    data-testid={reflectionSession ? 'conversation-reflection-badge' : undefined}
                  >
                    {reflectionSession
                      ? t('conversations.state.markComplete')
                      : stateLabel(session, state, t, lang)}
                  </em>
                </span>
                <small>{sessionPreview(session, t)}</small>
              </span>
              {unreadCount > 0 && <span className="conversation-unread-badge" aria-label={t('conversations.unreadCount', { count: unreadCount })}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
            </button>
          );
        })}
        {(filter === 'archived' || (!visibleItems.length && filter !== 'all')) && (
          <p className="conversation-list-empty">{filter === 'archived' ? t('conversations.archiveHelp') : t('conversations.filter.empty')}</p>
        )}
        </>}
        </div>
        </div>
      </aside>

      <div className={cn("conversation-thread", compactStatus && "has-compact-status")} aria-busy={loading || threadLoading}>
        {loading && !threadKey ? (
          <div className="conversation-thread-pending" role="status" aria-label={t('common.loading')} />
        ) : showThreadSkeleton && !selected && !selectedGroup ? (
          <div className="conversation-thread-skeleton" role="status" aria-label={t('common.loading')}>
            <Skeleton className="h-16 w-full rounded-[var(--panel-radius)]" />
            <div className="conversation-thread-skeleton-message"><Skeleton className="h-24 w-2/3 rounded-[var(--panel-radius)]" /><Skeleton className="h-16 w-1/2 self-end rounded-[var(--panel-radius)]" /></div>
            <Skeleton className="mt-auto h-12 w-full rounded-[var(--panel-radius)]" />
          </div>
        ) : !selected && !selectedGroup ? (
          <div className="conversation-placeholder"><MessageCircle /><p>{t('conversations.select')}</p></div>
        ) : (
          <>
            {selectedGroup ? <header className="conversation-header">
              <Button className="conversation-back" type="button" variant="ghost" size="icon" onClick={closeThread} aria-label={t('common.close')}><ChevronLeft aria-hidden="true" /></Button>
              <Avatar className="size-9"><AvatarFallback className="text-secondary-foreground"><UsersRound className="size-4" /></AvatarFallback></Avatar>
              <div className="conversation-header-person"><strong>{selectedGroup.name}</strong><span>{selectedGroup.description || t('nav.groups')}</span></div>
              <div className="conversation-header-actions"><Button type="button" variant="ghost" size="icon" onClick={openGroupOverview} aria-label={t('groups.info')} title={t('groups.info')} aria-haspopup="dialog"><Info aria-hidden="true" /></Button></div>
            </header> : <header className="conversation-header">
              <Button className="conversation-back" type="button" variant="ghost" size="icon" onClick={closeThread} aria-label={t('common.close')}><ChevronLeft aria-hidden="true" /></Button>
              {person?.id ? <Link to={`/profile/${person.id}`} className="conversation-peer-link focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" aria-label={`${t('conversations.profile')}: ${person.name || ''}`} title={t('conversations.profile')}>
                <Avatar className="size-9"><AvatarFallback style={{ backgroundColor: STATE_FILL[rowState(selected)] }}>{initials(person?.name)}</AvatarFallback></Avatar>
              </Link> : <Avatar className="size-9"><AvatarFallback style={{ backgroundColor: STATE_FILL[rowState(selected)] }}>{initials(person?.name)}</AvatarFallback></Avatar>}
              <div className="conversation-header-person"><strong>{person?.name}</strong><span>{reflectionGateSession && reflectionGateSession.id !== selected.id ? t('conversations.journey.earlierReflectionTitle') : stateLabel(selected, rowState(selected), t, lang)}</span></div>
              <div className="conversation-header-actions">
                <Button type="button" variant="ghost" size="icon" onClick={() => setOverviewOpen(true)} aria-label={t('conversations.requestDetails')} title={t('conversations.requestDetails')} aria-haspopup="dialog"><Info aria-hidden="true" /></Button>
                {peerHistoryAvailable && <Button type="button" variant="ghost" size="icon" className="conversation-header-delete" onClick={deleteConversation} disabled={deleting} aria-label={t('conversations.delete')} title={t('conversations.delete')}><Trash2 aria-hidden="true" /></Button>}
              </div>
            </header>}
            {compactStatus && <div className="conversation-lifecycle-dock">{lifecycleCard}</div>}
            <div className="conversation-messages" ref={messagesRef}>
              {!compactStatus && lifecycleCard}
              {showThreadSkeleton ? <div className="conversation-messages-skeleton" role="status" aria-label={t('common.loading')}>
                <Skeleton className="h-28 w-2/3 rounded-[var(--panel-radius)]" />
                <Skeleton className="h-20 w-1/2 self-end rounded-[var(--panel-radius)]" />
                <Skeleton className="h-24 w-3/5 rounded-[var(--panel-radius)]" />
              </div> : <>
              {hasOlder && <Button type="button" variant="ghost" size="sm" className="mx-auto mb-4 flex" disabled={loadingOlder} onClick={loadOlderMessages}>{t('conversations.loadOlder')}</Button>}
              {timelineItems.map((message, index) => {
                const day = chatDayKey(message.created_at);
                const showDay = day && day !== chatDayKey(timelineItems[index - 1]?.created_at);
                const event = message.kind === 'system' || message.kind === 'schedule' ? timelineEvent(message, t) : null;
                const EventIcon = event?.icon;
                const itemSession = message.kind === 'request-card' ? message.session : selectedConversationSessions.find(session => session.id === message.session_id) || selected;
                const isCurrentRequest = itemSession?.id === selected?.id;
                const itemNeedsReflection = itemSession && needsMeetingReflection(itemSession);
                return <React.Fragment key={message.id}>
                  {showDay && <div className="conversation-day"><time dateTime={day}>{dayFormatter.format(new Date(message.created_at))}</time></div>}
                  {message.kind === 'request-card' ? <article className={cn('conversation-request-card', itemSession.isMentee ? 'is-mine' : 'is-theirs')}>
                <div className="conversation-request-top"><span><MessageSquareText aria-hidden="true" />{t('conversations.requestCard')}</span><time dateTime={itemSession.created_at}>{formatChatClock(itemSession.created_at)}</time></div>
                <h2>{requestText(itemSession.title, t('conversations.requestTitle'))}</h2>
                {itemSession.pre_session_question && itemSession.pre_session_question.trim() !== itemSession.title?.trim() && <p className="conversation-request-focus">{requestText(itemSession.pre_session_question)}</p>}
                {itemSession.outbound_message && <p className="conversation-request-body">{requestText(itemSession.outbound_message)}</p>}
                <div className="conversation-request-meta">
                  {itemSession.follow_up_intent && <span>{itemSession.follow_up_intent === 'ongoing' ? copy.ongoing : copy.oneOff}</span>}
                  {(itemSession.topics || []).map(topic => <span key={topic}>{topic}</span>)}
                </div>
                {itemNeedsReflection && itemSession.id !== reflectionGateSession?.id && <div className="conversation-request-actions conversation-reflection-action">
                  <span className="conversation-reflection-copy"><strong>{t('components.meeting.yourReflectionPrivate')}</strong><small>{t(itemSession.isMentor ? 'components.meeting.reflectionPromptMentor' : 'components.meeting.reflectionPromptMentee')}</small></span>
                  <MeetingFeedback key={`reflection-${itemSession.id}`} session={itemSession} onSaved={finishMeetingReflection} actionClassName="conversation-reflection-button" />
                </div>}
                {itemSession.viewer_completed && itemSession.id !== lifecycleSession?.id && <div className="conversation-request-actions"><MeetingFeedback session={itemSession} onSaved={finishMeetingReflection} /></div>}
                {isCurrentRequest && !showLifecycle && (['cancelled', 'declined', 'completed'].includes(itemSession.status) || isExpired(itemSession)) && itemSession.isMentee && <div className="conversation-request-actions"><Button type="button" size="sm" onClick={() => setNewRequestOpen(true)}>{t('conversations.newRequest')}</Button></div>}
              </article> : event ? <div className="conversation-event"><EventIcon aria-hidden="true" /><strong>{event.title}</strong><time dateTime={message.created_at}>{formatChatClock(message.created_at)}</time></div>
                    : <div className={cn('conversation-message', message.sender_id === user?.id ? 'is-mine' : 'is-theirs')}>
                      {selectedGroup && message.sender_id !== user?.id && <strong>{message.sender_name}</strong>}<p>{message.body}</p><time dateTime={message.created_at}>{formatChatClock(message.created_at)}</time>
                    </div>}
                </React.Fragment>;
              })}
              </>}
            </div>

            <form className="conversation-composer" onSubmit={sendMessage}>
                <ActionMenu label={t(selectedGroup ? 'groups.info' : 'conversations.composerActions')} items={composerActions} side="top" icon={Plus} iconOnly />
                <textarea data-control-radius-exempt ref={composerRef} rows={1} value={draft} enterKeyHint="send" data-gramm="false" onChange={(event) => setDrafts(items => ({ ...items, [threadKey]: event.target.value }))} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form.requestSubmit(); } }} placeholder={t('conversations.messagePlaceholder')} maxLength={6000} aria-label={t('conversations.messagePlaceholder')} />
                <Button type="submit" size="icon" className="send-spark" onPointerDown={event => { if (document.activeElement === composerRef.current) event.preventDefault(); }} disabled={!draft.trim() || sending} aria-label={t('conversations.send')}><ArrowUp aria-hidden="true" /></Button>
            </form>
          </>
        )}
        {error && <p className="conversation-error" role="alert">{error}</p>}
      </div>
      {newRequestOpen && person && <SessionRequestModal mentor={person} onClose={() => setNewRequestOpen(false)} onSuccess={async (session) => { setNewRequestOpen(false); const refreshed = await loadSessions(); navigate(sessionPath(refreshed.find(item => item.id === session.id) || session)); }} />}
      {reflectionTarget && <MeetingFeedback key={reflectionTarget.id} session={reflectionTarget} onSaved={loadSessions} onClose={() => setReflectionTarget(null)} />}
      <Dialog open={editRequestOpen} onOpenChange={value => { if (!editRequestSaving) setEditRequestOpen(value); }}>
        <DialogContent className="conversation-overview">
          <DialogHeader><DialogTitle>{t('conversations.editRequest')}</DialogTitle><DialogDescription>{t('conversations.action.editHelp')}</DialogDescription></DialogHeader>
          <form onSubmit={saveEditedRequest} className="grid gap-4">
            <Field label={t('components.sessionRequest.requestTitle')} value={editRequestDraft.title} maxLength={120} required onChange={event => setEditRequestDraft(current => ({ ...current, title: event.target.value }))} />
            <label className="grid gap-2 text-sm font-medium">{t('conversations.action.focus')}<textarea className="input min-h-28 resize-y font-normal" value={editRequestDraft.question} maxLength={6000} required onChange={event => setEditRequestDraft(current => ({ ...current, question: event.target.value }))} /></label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setEditRequestOpen(false)} disabled={editRequestSaving}>{t('common.cancel')}</Button><Button type="submit" disabled={editRequestSaving || !editRequestDraft.title.trim() || !editRequestDraft.question.trim()}>{t('profile.btn.save')}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {selected && <Dialog open={overviewOpen} onOpenChange={setOverviewOpen}>
        <DialogContent mobilePage className="conversation-overview conversation-request-overview">
          <DialogHeader>
            <DialogTitle>{t('conversations.requestDetails')}</DialogTitle>
          </DialogHeader>
          <div className="conversation-overview-body">
            <div className="conversation-overview-fact">
              <p className="label-meta">{t('components.sessionRequest.requestTitle')}</p>
              <p className="text-sm">{selected.title || '—'}</p>
            </div>
            <div className="conversation-overview-fact conversation-overview-person">
              <p className="label-meta">{t('conversations.person')}</p>
              <div>
                <strong>{person?.name}</strong>
                <ButtonLink variant="outline" size="sm" to={`/profile/${person?.id}`}><UserRound aria-hidden="true" />{t('conversations.profile')}</ButtonLink>
              </div>
            </div>
            <div className="conversation-overview-fact">
              <p className="label-meta">{t('components.sessionRequest.reviewTopics')}</p>
              {selected.topics?.length ? <div className="conversation-overview-pills">{selected.topics.map(topic => <span key={topic}>{topic}</span>)}</div> : <p className="text-sm text-muted-foreground">—</p>}
            </div>
            <div className="conversation-overview-fact">
              <p className="label-meta">{t('components.sessionRequest.reviewWhen')}</p>
              <p className="text-sm">{selected.scheduled_at ? formatDayTime(selected.scheduled_at, lang) : t('components.sessionRequest.reviewNoTime')}</p>
            </div>
            <div className="conversation-overview-fact">
              <p className="label-meta">{t('conversations.statusLabel')}</p>
              <p className="text-sm">{statusLabel(selected, t)}</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <div className="conversation-overview-actions">
            {peerHistoryAvailable && <Button type="button" variant="outline" size="sm" disabled={archiving} onClick={toggleArchive}>{selected.conversation_archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}{t(selected.conversation_archived ? 'conversations.restore' : 'conversations.archive')}</Button>}
            {peerHistoryAvailable && <Button type="button" variant="danger" size="sm" className="conversation-overview-delete" disabled={deleting} onClick={deleteConversation}><Trash2 aria-hidden="true" />{t('conversations.delete')}</Button>}
          </div>
        </DialogContent>
      </Dialog>}
      {selectedGroup && <Dialog open={groupOverviewOpen} onOpenChange={setGroupOverviewOpen}>
        <DialogContent mobilePage className="conversation-overview">
          <DialogHeader>
            <DialogTitle>{selectedGroup.name}</DialogTitle>
            <DialogDescription>{selectedGroup.description || t('groups.chatSubtitle')}</DialogDescription>
          </DialogHeader>
          <div className="conversation-overview-body">
            {selectedGroup.is_owner && <p className="text-sm text-muted-foreground">{t('groups.youManage')}</p>}
            <section aria-label={t('groups.members', { count: selectedGroup.member_count || groupMembers.length })}>
              <p className="label-meta">{t('groups.members', { count: selectedGroup.member_count || groupMembers.length })}</p>
              {groupMembersLoading ? <div role="status" className="space-y-2"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
                : groupMembersError ? <p className="text-sm text-muted-foreground">{t('groups.membersError')}</p>
                  : <div className="grid max-h-72 gap-2 overflow-y-auto">
                    {groupMembers.map(member => {
                      const isOwner = member.role === 'owner' || (selectedGroup.is_owner && member.user_id === user?.id);
                      return <div key={member.user_id} className="flex items-center gap-3 rounded-[var(--item-radius)] bg-[var(--control-surface)] p-3">
                      <Avatar className="size-9"><AvatarFallback>{initials(member.name)}</AvatarFallback></Avatar>
                      <span className="min-w-0 flex-1 truncate font-medium">{member.name}</span>
                      {isOwner && <span className="rounded-full bg-background px-2 py-1 text-xs font-medium text-foreground">{t('groups.ownerLabel')}</span>}
                    </div>;
                    })}
                    {groupMembers.length === 0 && <p className="text-sm text-muted-foreground">{t('groups.noMembers')}</p>}
                  </div>}
            </section>
          </div>
          {selectedGroup.is_owner && <DialogFooter className="conversation-overview-footer">
            <Button type="button" size="sm" onClick={() => { setGroupOverviewOpen(false); navigate(`/groups?manage=${selectedGroup.id}`); }}>{t('groups.manageMembers')}</Button>
          </DialogFooter>}
        </DialogContent>
      </Dialog>}
      <Dialog open={withdrawOpen} onOpenChange={value => { if (!withdrawing) setWithdrawOpen(value); }}>
        <DialogContent className="conversation-overview" showCloseButton={!withdrawing}>
          <DialogHeader>
            <DialogTitle>{t('conversations.withdrawConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('conversations.withdrawConfirmBody')}</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="conversation-overview-footer">
            <Button type="button" size="sm" variant="ghost" disabled={withdrawing} onClick={() => setWithdrawOpen(false)}>{t('conversations.keepRequest')}</Button>
            <Button type="button" size="sm" variant="danger"  disabled={withdrawing} onClick={withdrawRequest}>{t('conversations.withdraw')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </section>
  );
}
