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

// Every new lifecycle stage must declare its inbox and action behavior.
type Stage = ReturnType<typeof sessionJourney>;
type Rule = { bucket: InboxState; active?: boolean; schedule?: boolean };
const rules: Record<Stage, Rule> = {
  request_received: { bucket: 'needs', active: true },
  request_sent: { bucket: 'waiting', active: true },
  agree_time: { bucket: 'needs', active: true, schedule: true },
  time_proposed: { bucket: 'needs', active: true, schedule: true },
  time_waiting: { bucket: 'waiting', active: true, schedule: true },
  meeting_set: { bucket: 'scheduled', active: true, schedule: true },
  in_progress: { bucket: 'scheduled', active: true },
  reflect: { bucket: 'needs' },
  waiting_for_other_reflection: { bucket: 'waiting' },
  complete: { bucket: 'past' },
  closed: { bucket: 'past' },
  expired: { bucket: 'closed' },
  declined: { bucket: 'closed' },
  cancelled: { bucket: 'closed' },
};

export const CONVERSATION_FILTERS: { key: string; label: string; match: (state: InboxState, session: Session) => boolean; groups?: boolean }[] = [
  { key: 'all', label: 'conversations.filter.all', match: (_state, session) => !session?.conversation_archived, groups: true },
  { key: 'needs', label: 'conversations.filter.needsYou', match: (state, session) => !session?.conversation_archived && state === 'needs' },
  { key: 'waiting', label: 'conversations.filter.waiting', match: (state, session) => !session?.conversation_archived && state === 'waiting' },
  { key: 'scheduled', label: 'conversations.filter.scheduled', match: (state, session) => !session?.conversation_archived && state === 'scheduled' },
  { key: 'past', label: 'conversations.filter.past', match: (state, session) => !session?.conversation_archived && (state === 'past' || state === 'closed') },
  { key: 'groups', label: 'nav.groups', match: () => false, groups: true },
  { key: 'archived', label: 'conversations.filter.archived', match: (_state, session) => !!session?.conversation_archived },
];

function conversationPeerId(session: Session, viewerId: string) {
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

// Group once per snapshot. The lookup also resolves links to older meetings.
export function indexConversations(sessions: Session[], viewerId: string, now = Date.now()) {
  const grouped = supportsPeerConversationHistory(sessions);
  const histories = new Map<string | number, Session[]>();
  for (const session of grouped ? newestSessionsFirst(sessions) : sessions) {
    const key = grouped ? conversationPeerId(session, viewerId) : session.id;
    if (key == null) continue;
    const history = histories.get(key) || [];
    history.push(session);
    histories.set(key, history);
  }
  const threads = Array.from(histories.values(), history => {
    const session = history[0];
    const peer = session.mentor_id === viewerId ? session.mentee : session.mentor;
    const flow = historyFlow(history, peer?.mentorship_available !== false, now);
    return { session, history, flow, state: flow.state };
  });
  const bySession = new Map<number, typeof threads[number]>();
  for (const thread of threads) {
    for (const session of thread.history) bySession.set(session.id, thread);
  }
  return { threads, bySession, grouped };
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
    if (Date.parse(session.proposed_time_at) <= now) {
      return session.scheduled_at ? 'meeting_set' : 'agree_time';
    }
    return proposedByViewer ? 'time_waiting' : 'time_proposed';
  }
  if (!session.scheduled_at) return 'agree_time';
  return 'meeting_set';
}

export function needsMeetingReflection(session: Session, now = Date.now()) {
  return sessionJourney(session, now) === 'reflect';
}

// A newer live request owns the action bar. Older private reflections
// stay actionable in history and count toward the Needs you filter.
function historyFlow(history: Session[], mentorAvailable: boolean, now: number) {
  let active: Session | null = null;
  let reflection: Session | null = null;
  for (const item of history) {
    const stage = sessionJourney(item, now);
    if (!active && rules[stage].active) active = item;
    if (!reflection && stage === 'reflect') reflection = item;
    if (active && reflection) break;
  }
  const current = active || reflection || history[0] || null;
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
    state: reflection ? 'needs' as const : rules[stage].bucket,
    showNextStep: !!active || stage === 'reflect',
    canRequestAgain: !requestBlock,
    canEditRequest,
    canWithdraw: canEditRequest,
    canCancelMeeting,
    canSchedule: !!rules[stage].schedule,
    reflectionTarget,
  };
}

export const emptyFlow = historyFlow([], false, 0);

export function meetingFeedback(session: Session, reflection: string, rating: number | null) {
  return {
    ...(!session.viewer_completed ? { status: 'completed' } : {}),
    [session.isMentor ? 'mentor_reflection' : 'reflection']: reflection.trim() || null,
    [session.isMentor ? 'mentor_rating' : 'mentee_rating']: rating,
  };
}

// Prefer a live or imminent meeting, then a decision, then the next booking.
// Preserve the inbox's newest-first ordering for equally urgent requests.
export function nextConversation(threads: Thread[], now = Date.now()) {
  let next = null;
  for (const thread of threads) {
    if (thread.session.conversation_archived) continue;
    let { current: session, stage } = thread.flow;
    if (thread.flow.reflection && (stage === 'request_sent' || stage === 'time_waiting')) {
      session = thread.flow.reflection;
      stage = 'reflect';
    }
    if (!session) continue;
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
