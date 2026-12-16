import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextConversation, indexConversations, visibleThreads, CONVERSATION_FILTERS, requestText,
  resumableSearch, clearSentDraft, needsMeetingReflection, meetingFeedback,
  conversationUnreadCount, supportsPeerConversationHistory, sessionJourney,
} from '../client/src/lib/conversations.ts';

const now = Date.parse('2026-10-01T12:00:00Z');
function thread(sessions, at = now) {
  return indexConversations(sessions, 'viewer', at).threads[0];
}

function conversationState(session, at) {
  return thread([{ id: 1, ...session }], at).state;
}

test('Home and Messages use identical request and meeting states', () => {
  assert.equal(conversationState({ status: 'pending', isMentor: true }, now), 'needs');
  assert.equal(conversationState({ status: 'pending', isMentor: false }, now), 'waiting');
  assert.equal(conversationState({ status: 'pending', request_expires_at: '2026-09-30' }, now), 'closed');
  assert.equal(conversationState({ status: 'scheduled', scheduled_at: '2026-10-02' }, now), 'scheduled');
  assert.equal(conversationState({ status: 'scheduled', scheduled_at: '2026-09-30' }, now), 'needs');
  assert.equal(conversationState({ status: 'scheduled', viewer_completed: true }, now), 'waiting');
  assert.ok(CONVERSATION_FILTERS.find(f => f.key === 'past').match('closed'));
});

test('one participant-facing journey determines the next step for both people', () => {
  const pending = { status: 'pending', request_expires_at: '2026-10-04T00:00:00Z' };
  const cases = [
    [{ ...pending, isMentor: true }, 'request_received', 'needs'],
    [{ ...pending, isMentor: false }, 'request_sent', 'waiting'],
    [{ status: 'scheduled', scheduled_at: null }, 'agree_time', 'needs'],
    [{ status: 'scheduled', scheduled_at: '2026-10-02' }, 'meeting_set', 'scheduled'],
    [{ status: 'scheduled', scheduled_at: '2026-09-30' }, 'reflect', 'needs'],
    [{ status: 'scheduled', scheduled_at: '2026-09-30', viewer_completed: true }, 'waiting_for_other_reflection', 'waiting'],
    [{ status: 'completed', viewer_completed: true }, 'complete', 'past'],
    [{ status: 'completed', viewer_completed: false }, 'reflect', 'needs'],
    [{ status: 'cancelled' }, 'cancelled', 'closed'],
    [{ ...pending, request_expires_at: '2026-09-30' }, 'expired', 'closed'],
  ];
  for (const [session, stage, bucket] of cases) {
    assert.equal(sessionJourney(session, now), stage);
    assert.equal(conversationState(session, now), bucket);
    assert.equal(thread([{ id: 1, ...session }]).flow.stage, stage);
  }
});

test('a peer chat has one current state and one set of allowed actions', () => {
  const base = { mentor_id: 'mentor', mentee_id: 'viewer', isMentee: true, conversation_archived: false };
  const past = { ...base, id: 1, status: 'completed', viewer_completed: true, created_at: '2026-09-01' };
  const pending = { ...base, id: 2, status: 'pending', created_at: '2026-09-30', request_expires_at: '2026-10-05' };
  const open = thread([past, pending]).flow;
  assert.equal(open.current.id, 2);
  assert.equal(open.stage, 'request_sent');
  assert.equal(open.requestBlock, 'pending');
  assert.equal(open.canEditRequest, true);
  assert.equal(open.canRequestAgain, false);

  const scheduled = { ...pending, status: 'scheduled', scheduled_at: '2026-10-02' };
  const meeting = thread([past, scheduled]).flow;
  assert.equal(meeting.stage, 'meeting_set');
  assert.equal(meeting.canSchedule, true);
  assert.equal(meeting.canCancelMeeting, true);
  assert.equal(meeting.canEditRequest, false);

  const reflected = { ...scheduled, viewer_completed: true, mentee_completed_at: '2026-10-01' };
  assert.equal(thread([scheduled, { ...reflected, id: 5 }]).state, 'scheduled');
  const waiting = thread([past, reflected]).flow;
  assert.equal(waiting.stage, 'waiting_for_other_reflection');
  assert.equal(waiting.requestBlock, null);
  assert.equal(waiting.canRequestAgain, true);
  assert.equal(waiting.canSchedule, false);
  assert.equal(waiting.canCancelMeeting, false);

  const closed = thread([past]).flow;
  assert.equal(closed.canRequestAgain, true);
  assert.equal(thread([{ ...past, mentor: { mentorship_available: false } }]).flow.requestBlock, 'unavailable');

  const overdue = { ...base, id: 3, status: 'scheduled', scheduled_at: '2026-09-20', created_at: '2026-09-18' };
  const newerClosed = { ...base, id: 4, status: 'cancelled', created_at: '2026-09-29' };
  assert.equal(thread([newerClosed, { ...reflected, created_at: '2026-09-10' }]).state, 'closed');
  const unfinished = thread([newerClosed, overdue]).flow;
  assert.equal(unfinished.current.id, 3);
  assert.equal(unfinished.stage, 'reflect');
  assert.equal(unfinished.canRequestAgain, false);
  const overlapping = thread([pending, overdue]).flow;
  assert.equal(overlapping.requestBlock, 'reflect');
  assert.equal(overlapping.current.id, pending.id);
  assert.equal(overlapping.reflectionTarget.id, overdue.id);
  assert.equal(overlapping.canWithdraw, true);
  const inbox = indexConversations([pending, overdue], 'viewer', now);
  assert.equal(nextConversation(inbox.threads, now)?.session, overdue);
  assert.equal(inbox.bySession.get(3), inbox.bySession.get(2));
  assert.equal(inbox.bySession.get(2).flow, inbox.threads[0].flow);
});

test('a proposed time needs the other participant before it becomes the meeting time', () => {
  const base = { status: 'scheduled', scheduled_at: '2026-10-02', proposed_time_at: '2026-10-03',
    mentor_id: 'mentor', mentee_id: 'viewer', proposed_time_by: 'viewer' };
  assert.equal(sessionJourney({ ...base, isMentee: true }, now), 'time_waiting');
  assert.equal(conversationState({ ...base, isMentee: true }, now), 'waiting');
  assert.equal(sessionJourney({ ...base, isMentor: true }, now), 'time_proposed');
  assert.equal(conversationState({ ...base, isMentor: true }, now), 'needs');
  assert.equal(sessionJourney({ ...base, scheduled_at: '2026-09-30', isMentor: true }, now), 'reflect');
});

test('an expired suggestion stops waiting without losing a confirmed appointment', () => {
  const proposal = { status: 'scheduled', proposed_time_at: new Date(now).toISOString(),
    mentor_id: 'mentor', mentee_id: 'viewer', proposed_time_by: 'viewer' };
  assert.equal(sessionJourney(proposal, now - 1), 'time_waiting');
  assert.equal(sessionJourney(proposal, now), 'agree_time');
  assert.equal(conversationState(proposal, now), 'needs');
  assert.equal(sessionJourney({ ...proposal, isMentor: true }, now), 'agree_time');
  assert.equal(sessionJourney({ ...proposal, scheduled_at: '2026-10-02' }, now), 'meeting_set');
});

test('sending clears only the original thread draft and never newer typing', () => {
  const drafts = { 'session:1': 'Send A', 'group:1': 'Keep B' };
  assert.deepEqual(clearSentDraft(drafts, 'session:1', 'Send A'), { 'group:1': 'Keep B' });
  assert.equal(clearSentDraft(drafts, 'session:1', 'Earlier A'), drafts);
  assert.equal(drafts['session:1'], 'Send A');
});

test('the conversation list mixes active groups with direct chats by latest activity', () => {
  const sessions = [
    { id: 1, status: 'pending', isMentor: false, updated_at: '2026-10-03T10:00:00Z' },
    { id: 2, status: 'completed', updated_at: '2026-10-01T10:00:00Z' },
  ];
  const groups = [
    { id: 7, latest_message_at: '2026-10-04T10:00:00Z' },
    { id: 8, created_at: '2026-10-02T10:00:00Z' },
  ];

  const { threads } = indexConversations(sessions, 'viewer', now);
  assert.deepEqual(visibleThreads(threads, groups, 'all').map(item => `${item.kind}:${item.data.id}`), [
    'group:7', 'session:1', 'group:8', 'session:2',
  ]);
  assert.deepEqual(visibleThreads(threads, groups, 'groups').map(item => item.data.id), [7, 8]);
  assert.deepEqual(visibleThreads(threads, groups, 'waiting').map(item => item.data.id), [1]);
});

test('meeting feedback is private to the participant and completion is not re-stamped', () => {
  const meeting = { status: 'scheduled', scheduled_at: '2026-09-30', isMentor: true };
  assert.equal(needsMeetingReflection(meeting, now), true);
  assert.equal(needsMeetingReflection({ ...meeting, scheduled_at: '2026-10-02' }, now), false);
  assert.equal(needsMeetingReflection({ ...meeting, scheduled_at: null }, now), false);
  assert.equal(needsMeetingReflection({ ...meeting, status: 'pending' }, now), false);
  assert.equal(needsMeetingReflection({ ...meeting, needs_my_completion: true }, now), true);
  assert.equal(needsMeetingReflection({ ...meeting, status: 'cancelled', needs_my_completion: true }, now), false);
  assert.equal(needsMeetingReflection({ ...meeting, status: 'declined', needs_my_completion: true }, now), false);
  assert.equal(needsMeetingReflection({ ...meeting, viewer_completed: true, needs_my_completion: true }, now), false);
  const thread = [
    { id: 2, mentor_id: 'mentor', mentee_id: 'viewer', status: 'cancelled', needs_my_completion: true, created_at: '2026-10-02', conversation_archived: false },
    { id: 1, mentor_id: 'mentor', mentee_id: 'viewer', status: 'scheduled', scheduled_at: '2026-09-30', needs_my_completion: true, created_at: '2026-09-01', conversation_archived: false },
  ];
  assert.equal(indexConversations(thread, 'viewer', now).bySession.get(2).flow.reflection?.id, 1);
  assert.deepEqual(meetingFeedback(meeting, ' Useful ', 4), { status: 'completed', mentor_reflection: 'Useful', mentor_rating: 4 });
  assert.deepEqual(meetingFeedback({ ...meeting, isMentor: false, viewer_completed: true }, '', null), { reflection: null, mentee_rating: null });
  assert.deepEqual(meetingFeedback({ ...meeting, status: 'completed', isMentor: false, viewer_completed: false }, ' Next ', 5), { status: 'completed', reflection: 'Next', mentee_rating: 5 });
});

test('repeated mentoring sessions form one peer conversation', () => {
  const sessions = [
    { id: 1, mentor_id: 'mentor', mentee_id: 'viewer', created_at: '2026-09-01', last_activity_at: '2026-09-02', conversation_archived: false },
    { id: 2, mentor_id: 'mentor', mentee_id: 'viewer', created_at: '2026-10-01', last_activity_at: '2026-10-02', conversation_archived: false },
    { id: 3, mentor_id: 'other', mentee_id: 'viewer', created_at: '2026-09-15', last_activity_at: '2026-09-16', conversation_archived: false },
  ];
  assert.deepEqual(indexConversations(sessions, 'viewer').threads.map(item => item.session).map(session => session.id), [2, 3]);
  assert.deepEqual(indexConversations(sessions, 'viewer').bySession.get(1).history.map(session => session.id), [2, 1]);
  assert.equal(conversationUnreadCount(indexConversations(sessions, 'viewer').bySession.get(1).history, { 1: 2, 2: 3 }), 5);
});

test('a newer request cannot hide an older meeting that needs reflection', () => {
  const sessions = [
    { id: 1, mentor_id: 'mentor', mentee_id: 'viewer', status: 'scheduled', scheduled_at: '2026-09-30', viewer_completed: false, created_at: '2026-09-01', last_activity_at: '2026-09-30', conversation_archived: false },
    { id: 2, mentor_id: 'mentor', mentee_id: 'viewer', status: 'pending', isMentor: false, created_at: '2026-10-02', last_activity_at: '2026-10-02', conversation_archived: false },
  ];
  assert.equal(thread(sessions).state, 'needs');
  assert.deepEqual(visibleThreads(indexConversations(sessions, 'viewer', now).threads, [], 'needs').map(item => item.data.id), [2]);
  assert.equal(thread(sessions).flow.current.id, 2);
  assert.equal(thread(sessions).flow.reflection?.id, 1);
});

test('the old session API remains usable while the migration rolls out', () => {
  const sessions = [{ id: 1, mentor_id: 'mentor', mentee_id: 'viewer' }, { id: 2, mentor_id: 'mentor', mentee_id: 'viewer' }];
  assert.equal(supportsPeerConversationHistory(sessions), false);
  assert.deepEqual(indexConversations(sessions, 'viewer').threads.map(item => item.session), sessions);
  assert.deepEqual(indexConversations(sessions, 'viewer').bySession.get(1).history, [sessions[0]]);
});
test('internal criteria stay private and only unfinished searches resume', () => {
  assert.equal(requestText('{"role":"finance"}', 'Finance advice'), 'Finance advice');
  assert.equal(requestText('["finance"]', 'Finance advice'), 'Finance advice');
  assert.equal(requestText('Finance advice'), 'Finance advice');
  assert.equal(resumableSearch({ id: '1', turns: [{ role: 'assistant', kind: 'matches' }] }), true);
  assert.equal(resumableSearch({ id: '1', archived: true, turns: [{ role: 'assistant', kind: 'draft' }] }), false);
  assert.equal(resumableSearch({ id: '1', turns: [{ role: 'assistant', kind: 'no_match' }] }), false);
});

test('both participants move from scheduled to live to reflection at the exact boundaries', () => {
  for (const isMentor of [true, false]) {
    const meeting = { status: 'scheduled', scheduled_at: new Date(now).toISOString(), duration_minutes: 30, isMentor, needs_my_completion: true };
    assert.equal(sessionJourney(meeting, now - 1), 'meeting_set');
    for (const time of [now, now + 1800000 - 1]) {
      assert.equal(sessionJourney(meeting, time), 'in_progress');
      assert.equal(conversationState(meeting, time), 'scheduled');
      assert.equal(needsMeetingReflection(meeting, time), false);
      assert.equal(thread([{ ...meeting, id: 1 }], time).flow.reflectionTarget, null);
    }
    assert.equal(sessionJourney(meeting, now + 1800000), 'reflect');
    assert.equal(needsMeetingReflection(meeting, now + 1800000), true);
  }
});

test('Home chooses a single relevant thread and never resurfaces archived meetings', () => {
  const booking = minutes => ({ status: 'scheduled', scheduled_at: new Date(now + minutes * 60000).toISOString(), duration_minutes: 30 });
  const request = { status: 'pending', isMentor: true };
  const live = booking(-5);
  const soon = booking(20);
  const later = booking(120);
  const done = booking(-90);
  const choose = (...items) => {
    const { threads } = indexConversations(items.map((item, id) => ({ ...item, id, mentor_id: String(id), mentee_id: 'viewer' })), 'viewer', now);
    return items[nextConversation(threads, now)?.session.id];
  };
  assert.equal(choose(request, later, soon, live), live);
  assert.equal(choose(request, soon), soon);
  assert.equal(choose(later, request), request);
  assert.equal(choose(done, booking(240), later), later);
  assert.equal(choose({ ...live, conversation_archived: true }, done), done);
  assert.equal(choose({ ...request, isMentor: false }, { ...done, viewer_completed: true }), undefined);
});
