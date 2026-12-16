import type { Group, Session, InboxState } from './session.ts';

export function isExpired(session: Session, now = Date.now()) {
  return !!session.expired_at || (session.status === 'pending' && !!session.request_expires_at && new Date(session.request_expires_at).getTime() <= now);
}

export function localDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function conversationStatusLabel(session: Session, t: (key: string, fallback?: string) => string) {
  return isExpired(session) ? t('conversations.status.expired') : t(`conversations.status.${session.status}`, session.status);
}

export function conversationState(session: Session, now = Date.now()) {
  const stage = sessionJourney(session, now);
  if (['request_received', 'agree_time', 'time_proposed', 'reflect'].includes(stage)) return 'needs';
  if (['request_sent', 'time_waiting', 'waiting_for_other_reflection'].includes(stage)) return 'waiting';
  if (stage === 'meeting_set' || stage === 'in_progress') return 'scheduled';
  return ['complete', 'closed'].includes(stage) ? 'past' : 'closed';
}

export const CONVERSATION_FILTERS: { key: string; label: string; match: (state: InboxState, session: Session) => boolean; groups?: boolean }[] = [
  { key: 'all', label: 'conversations.filter.all', match: (_state, session) => !session?.conversation_archived, groups: true },
  { key: 'needs', label: 'conversations.filter.needsYou', match: (state, session) => !session?.conversation_archived && state === 'needs' },
  { key: 'waiting', label: 'conversations.filter.waiting', match: (state, session) => !session?.conversation_archived && state === 'waiting' },
  { key: 'scheduled', label: 'conversations.filter.scheduled', match: (state, session) => !session?.conversation_archived && state === 'scheduled' },
  { key: 'past', label: 'conversations.filter.past', match: (state, session) => !session?.conversation_archived && (state === 'past' || state === 'closed') },
  { key: 'groups', label: 'nav.groups', match: () => false, groups: true },
  { key: 'archived', label: 'conversations.filter.archived', match: (_state, session) => !!session?.conversation_archived },
];

export function conversationPeerId(session: Session, viewerId: string) {
  if (!session || !viewerId) return null;
  return session.mentor_id === viewerId ? session.mentee_id : session.mentor_id;
}

export function supportsPeerConversationHistory(sessions: Session[]) {
  return sessions.some(session => Object.prototype.hasOwnProperty.call(session, 'conversation_archived'));
}

function newestSessionsFirst(sessions: Session[]) {
  return sessions.map((session, index) => ({ session, index, time: new Date(session.last_activity_at || session.created_at).getTime() }))
    .sort((a, b) => Number.isFinite(a.time) && Number.isFinite(b.time) && a.time !== b.time ? b.time - a.time : a.index - b.index)
    .map(item => item.session);
}

export function peerConversationSessions(sessions: Session[], session: Session, viewerId: string) {
  if (!supportsPeerConversationHistory(sessions)) return session ? [session] : [];
  const peerId = conversationPeerId(session, viewerId);
  if (!peerId) return [];
  return newestSessionsFirst(sessions.filter(item => conversationPeerId(item, viewerId) === peerId));
}

// The inbox shows one row per person. Its state must represent the whole
// relationship, otherwise a newer request can hide an older meeting that still
// needs the member's reflection.
export function peerConversationState(sessions: Session[], session: Session, viewerId: string, now = Date.now()) {
  return historyState(peerConversationSessions(sessions, session, viewerId), now);
}

function historyState(history: Session[], now: number): InboxState {
  const states = history.map(item => conversationState(item, now));
  if (states.includes('needs')) return 'needs';
  if (states.includes('scheduled')) return 'scheduled';
  if (states.includes('waiting')) return 'waiting';
  return states.includes('past') ? 'past' : 'closed';
}

// Group once per snapshot. The lookup also resolves links to older meetings.
export function indexConversations(sessions: Session[], viewerId: string, now = Date.now()) {
  const grouped = supportsPeerConversationHistory(sessions);
  const histories = new Map<string | number, Session[]>();
  const bySession = new Map<number, Session[]>();
  for (const session of grouped ? newestSessionsFirst(sessions) : sessions) {
    const key = grouped ? conversationPeerId(session, viewerId) : session.id;
    if (key == null) continue;
    const history = histories.get(key) || [];
    history.push(session);
    histories.set(key, history);
    bySession.set(session.id, history);
  }
  const threads = Array.from(histories.values(), history => ({
    session: history[0], history, state: historyState(history, now),
    flow: historyFlow(history, history[0], true, now),
  }));
  return { threads, bySession, grouped };
}

export function conversationThreads(sessions: Session[], viewerId: string) {
  return indexConversations(sessions, viewerId).threads.map(thread => thread.session);
}

export function conversationUnreadCount(sessions: Session[], counts: Record<number, number> = {}) {
  return sessions.reduce((total, session) => total + (counts[session.id] || 0), 0);
}

type Thread = ReturnType<typeof indexConversations>['threads'][number];
type InboxItem = { kind: 'session'; data: Session; thread: Thread; sourceIndex: number }
  | { kind: 'group'; data: Group; sourceIndex: number };

function activityTime(item: InboxItem) {
  const value = item.kind === 'group'
    ? item.data.latest_message_at || item.data.created_at
    : item.data.updated_at || item.data.last_activity_at || item.data.created_at;
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function conversationListItems(sessions: Session[], groups: Group[], filter = 'all', viewerId = '') {
  return visibleThreads(indexConversations(sessions, viewerId).threads, groups, filter);
}

export function visibleThreads(threads: Thread[], groups: Group[], filter: string) {
  const option = CONVERSATION_FILTERS.find(item => item.key === filter) || CONVERSATION_FILTERS[0];
  const items: InboxItem[] = [];
  for (const thread of threads) {
    if (option.match(thread.state, thread.session)) {
      items.push({ kind: 'session', data: thread.session, thread, sourceIndex: items.length });
    }
  }
  if (option.groups) {
    for (const data of groups) items.push({ kind: 'group', data, sourceIndex: items.length });
  }
  return items.sort((a, b) => activityTime(b) - activityTime(a) || a.sourceIndex - b.sourceIndex);
}

export function requestText(value: unknown, fallback = '') {
  const text = String(value || '').trim();
  // Search criteria belong to the matcher, never to the conversation UI.
  if (/^[{[]/.test(text)) return fallback;
  return text || fallback;
}

export function resumableSearch(thread: { id: string; archived?: boolean; turns?: { role: string; kind: string }[] }) {
  if (!thread?.id || thread.archived) return false;
  const turn = [...(thread.turns || [])].reverse().find(item => item?.role === 'assistant');
  return ['clarification', 'matches', 'draft'].includes(turn?.kind || '');
}

export function clearSentDraft(drafts: Record<string, string>, key: string, sentDraft: string) {
  if (drafts[key] !== sentDraft) return drafts;
  const next = { ...drafts };
  delete next[key];
  return next;
}

export function meetingEnd(session: Session) {
  return Date.parse(session.scheduled_at || '') + (session.duration_minutes || 60) * 60000;
}

export function canCompleteMeeting(session: Session, now = Date.now()) {
  return ['scheduled', 'completed'].includes(session?.status) && !session.viewer_completed
    && (session.status === 'completed' || meetingEnd(session) <= now);
}

// The same participant-facing state drives the inbox, header and action card.
// Database status alone cannot distinguish an accepted request without a time,
// a meeting that has passed, or one person's completed reflection.
export function sessionJourney(session: Session | null, now = Date.now()) {
  if (!session) return 'closed';
  if (isExpired(session, now)) return 'expired';
  if (session.status === 'pending') return session.isMentor ? 'request_received' : 'request_sent';
  if (session.status === 'declined') return 'declined';
  if (session.status === 'cancelled') return 'cancelled';
  if (!['scheduled', 'completed'].includes(session.status)) return 'closed';
  if (session.viewer_completed) return session.status === 'completed' ? 'complete' : 'waiting_for_other_reflection';
  if (session.status === 'completed') return 'reflect'; // legacy rows with only the other party stamped
  if (Date.parse(session.scheduled_at || '') <= now) return meetingEnd(session) > now ? 'in_progress' : 'reflect';
  if (session.proposed_time_at) {
    const proposedByViewer = session.isMentor
      ? session.proposed_time_by === session.mentor_id
      : session.proposed_time_by === session.mentee_id;
    if (proposedByViewer && Date.parse(session.proposed_time_at) <= now) {
      return session.scheduled_at ? 'meeting_set' : 'agree_time';
    }
    return proposedByViewer ? 'time_waiting' : 'time_proposed';
  }
  if (!session.scheduled_at) return 'agree_time';
  return 'meeting_set';
}

export function sessionJourneyStep(stage: ReturnType<typeof sessionJourney>) {
  if (['request_received', 'request_sent'].includes(stage)) return 1;
  if (['agree_time', 'time_proposed', 'time_waiting'].includes(stage)) return 2;
  if (stage === 'meeting_set' || stage === 'in_progress') return 3;
  if (['reflect', 'waiting_for_other_reflection', 'complete'].includes(stage)) return 4;
  return null;
}

// A stale `needs_my_completion` flag must never turn a cancelled, declined or
// expired request into a reflection task. Reflections belong only to meetings
// that happened (or whose completion has been explicitly recorded).
export function needsMeetingReflection(session: Session, now = Date.now()) {
  return canCompleteMeeting(session, now);
}

// Keep the inbox badge and the thread action bound to exactly the same
// session. This prevents a stale historical row from advertising a reflection
// that the opened thread cannot actually perform.
export function threadReflectionSession(sessions: Session[], session: Session, viewerId: string, now = Date.now()) {
  return peerConversationSessions(sessions, session, viewerId).find(item => needsMeetingReflection(item, now)) || null;
}

// One participant-facing state and one set of allowed transitions for a chat.
// A chat can contain older sessions, but an unfinished reflection or active
// request takes precedence over its latest historical session.
export function peerSessionFlow(sessions: Session[], session: Session, viewerId: string, mentorAvailable = true, now = Date.now()) {
  return historyFlow(peerConversationSessions(sessions, session, viewerId), session, mentorAvailable, now);
}

export function historyFlow(history: Session[], session: Session | null, mentorAvailable = true, now = Date.now()) {
  // The newest live request/meeting owns the dock. An older reflection
  // remains reachable on its own request and still gates a new request.
  const active = history.find(item => (item.status === 'pending' && !isExpired(item, now))
    || (item.status === 'scheduled' && !item.viewer_completed && !needsMeetingReflection(item, now)));
  const reflection = history.find(item => needsMeetingReflection(item, now));
  const current = active || reflection || history[0] || session || null;
  const stage = sessionJourney(current, now);
  const requestBlock = reflection ? 'reflect' : active
    ? active.status === 'pending' ? 'pending' : 'meeting'
    : !mentorAvailable ? 'unavailable' : null;
  const canEditRequest = !!current?.isMentee && stage === 'request_sent';
  const canCancelMeeting = current?.status === 'scheduled' && !current.viewer_completed
    && !current.mentor_completed_at && !current.mentee_completed_at;
  const reflectionTarget = reflection || (current?.viewer_completed ? current : null);
  return {
    current, stage, requestBlock, reflection,
    showNextStep: ['request_received', 'request_sent', 'agree_time', 'time_proposed', 'time_waiting', 'meeting_set', 'in_progress', 'reflect'].includes(stage),
    canRequestAgain: !requestBlock,
    canEditRequest,
    canWithdraw: canEditRequest,
    canCancelMeeting,
    canSchedule: ['agree_time', 'meeting_set', 'time_proposed', 'time_waiting'].includes(stage),
    reflectionTarget,
  };
}

export function meetingFeedback(session: Session, reflection: string, rating: number | null) {
  return {
    ...(!session.viewer_completed ? { status: 'completed' } : {}),
    [session.isMentor ? 'mentor_reflection' : 'reflection']: reflection.trim() || null,
    [session.isMentor ? 'mentor_rating' : 'mentee_rating']: rating,
  };
}

// Prefer a live or imminent meeting, then a decision, then the next booking.
// Preserve the inbox's newest-first ordering for equally urgent requests.
export function nextConversation(sessions: Session[], now = Date.now()) {
  let next = null;
  for (const session of sessions) {
    if (session.conversation_archived) continue;
    const stage = sessionJourney(session, now);
    const start = Date.parse(session.scheduled_at || '');
    const priorities: Partial<Record<typeof stage, number>> = {
      in_progress: 0,
      meeting_set: start <= now + 3600000 ? 1 : 3,
      request_received: 2, time_proposed: 2, agree_time: 2,
      reflect: 4,
    };
    const rank = priorities[stage];
    if (rank == null) continue;
    if (!next || rank < next.rank || (rank === next.rank && stage === 'meeting_set' && start < next.start)) {
      next = { session, stage, rank, start };
    }
  }
  return next;
}
