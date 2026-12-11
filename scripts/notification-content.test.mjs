import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMeetingTime, isDeliverable, isDeliverableEmail, messageFor } from '../supabase/functions/_shared/notification-content.mjs';

const now = Date.parse('2026-09-29T12:00:00Z');
const mentor = 'mentor-id';
const mentee = 'mentee-id';
const session = { mentor_id: mentor, mentee_id: mentee, status: 'pending', scheduled_at: null };
const row = (topic, user_id, payload = { session_id: 42 }, created_at = '2026-09-29T11:00:00Z') =>
  ({ topic, user_id, payload, created_at });

test('templates link to the conversation without trusting user text', () => {
  const message = messageFor('session_request_received', { session_id: 42 }, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.equal(message.subject, 'Someone would like your advice on MENT');
  assert.match(message.text, /^Hello,/);
  assert.match(message.text, /View the request: https:\/\/ment-labs.com\/c\/abcdefghijklmnop/);
  assert.match(message.text, /Privacy notice: https:\/\/ment-labs.com\/privacy/);
  assert.match(message.text, /\/c\/abcdefghijklmnop/);
  assert.match(message.html, /href="https:\/\/ment-labs\.com\/c\/abcdefghijklmnop"[^>]*>View the request<\/a>/);
  assert.match(message.html, /href="https:\/\/ment-labs\.com\/profile\?tab=availability"[^>]*>Email settings<\/a>/);
  assert.match(message.html, /href="https:\/\/ment-labs\.com\/privacy"[^>]*>Privacy notice<\/a>/);
  assert.match(message.html, /The Ment team/);
  assert.doesNotMatch(message.html, /View the request: https:\/\//);
  assert.doesNotMatch(messageFor('session_request_received', { session_id: 42 }, 'https://ment-labs.com').text, /session=42/);
  assert.equal(messageFor('session_request_received', { session_id: 'bad' }, 'https://ment-labs.com'), null);
});

test('request is sent only to the mentor while pending', () => {
  assert.equal(isDeliverable(row('session_request_received', mentor), session, now), true);
  assert.equal(isDeliverable(row('session_request_received', mentee), session, now), false);
  assert.equal(isDeliverable(row('session_request_received', mentor), { ...session, status: 'cancelled' }, now), false);
});

test('acceptance is sent only to the requester for an accepted session', () => {
  const accepted = { ...session, status: 'scheduled' };
  assert.equal(isDeliverable(row('session_request_accepted', mentee), accepted, now), true);
  assert.equal(isDeliverable(row('session_request_accepted', mentor), accepted, now), false);
});

test('meeting cancellation reaches only the other participant and names the former time', () => {
  const payload = { session_id: 42, actor_id: mentor, scheduled_at: '2026-11-12T14:30:00Z' };
  const cancelled = { ...session, status: 'cancelled', scheduled_at: payload.scheduled_at };
  const content = messageFor('session_meeting_cancelled', payload, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.match(content.subject, /meeting was cancelled/);
  assert.match(content.text, /Thursday 12 November 2026 at 15:30 CET/);
  assert.match(content.html, /href="https:\/\/ment-labs\.com\/c\/abcdefghijklmnop"/);
  assert.equal(isDeliverable(row('session_meeting_cancelled', mentee, payload), cancelled, now), true);
  assert.equal(isDeliverable(row('session_meeting_cancelled', mentor, payload), cancelled, now), false);
  assert.equal(isDeliverable(row('session_meeting_cancelled', mentee, payload), session, now), false);
});

test('request outcomes and time changes are delivered only while current', () => {
  const declined = { session_id: 42, actor_id: mentor };
  const withdrawn = { session_id: 42, actor_id: mentee };
  assert.equal(isDeliverable(row('session_request_declined', mentee, declined), { ...session, status: 'declined' }, now), true);
  assert.equal(isDeliverable(row('session_request_withdrawn', mentor, withdrawn), { ...session, status: 'cancelled' }, now), true);
  assert.match(messageFor('session_request_declined', declined, 'https://ment-labs.com').html, /href="https:\/\/ment-labs\.com\/explorer"/);
  const payload = { session_id: 42, actor_id: mentor, scheduled_at: '2026-11-12T14:30:00Z' };
  const scheduled = { ...session, status: 'scheduled', scheduled_at: payload.scheduled_at };
  assert.equal(isDeliverable(row('session_meeting_rescheduled', mentee, payload), scheduled, now), true);
  assert.equal(isDeliverable(row('session_meeting_rescheduled', mentee, payload), { ...scheduled, scheduled_at: '2026-11-13T14:30:00Z' }, now), false);
  assert.match(messageFor('session_meeting_rescheduled', payload, 'https://ment-labs.com').text, /15:30 CET/);
});

test('time proposals notify only the other person and expire after a decision', () => {
  const payload = { session_id: 42, actor_id: mentor, proposed_time_at: '2026-11-12T14:30:00Z' };
  const proposed = { ...session, status: 'scheduled', proposed_time_at: payload.proposed_time_at,
    proposed_time_by: mentor };
  assert.equal(isDeliverable(row('session_meeting_time_proposed', mentee, payload), proposed, now), true);
  assert.equal(isDeliverable(row('session_meeting_time_proposed', mentor, payload), proposed, now), false);
  assert.equal(isDeliverable(row('session_meeting_time_proposed', mentee, payload), { ...proposed, proposed_time_at: null }, now), false);
  assert.match(messageFor('session_meeting_time_proposed', payload, 'https://ment-labs.com').text, /Confirm or decline/);
  const declined = { session_id: 42, actor_id: mentee };
  assert.equal(isDeliverable(row('session_meeting_time_declined', mentor, declined), { ...proposed, proposed_time_at: null }, now), true);
  assert.equal(isDeliverable(row('session_meeting_time_declined', mentor, declined), proposed, now), false);
});

test('reminder is discarded after rescheduling or cancellation', () => {
  const payload = { session_id: 42, scheduled_at: '2026-09-30T10:00:00Z' };
  const reminder = row('meeting_reminder', mentor, payload);
  const booked = { ...session, status: 'scheduled', scheduled_at: payload.scheduled_at };
  assert.equal(isDeliverable(reminder, booked, now), true);
  assert.equal(isDeliverable(reminder, { ...booked, scheduled_at: '2026-09-30T11:00:00Z' }, now), false);
  assert.equal(isDeliverable(reminder, { ...booked, status: 'cancelled' }, now), false);
});

test('old queued mail is not sent during first enablement', () => {
  assert.equal(isDeliverable(row('reflection_reminder', mentor, {}, '2026-09-20T12:00:00Z'), null, now), false);
  assert.equal(isDeliverable(row('session_request_received', mentor, undefined, '2026-09-26T12:00:00Z'), session, now), false);
});

test('message notification contains no member-written content and expires once read', () => {
  const payload = { session_id: 42, message_id: 9 };
  const notification = row('session_message_received', mentor, payload);
  const message = {
    id: 9, session_id: 42, sender_id: mentee, kind: 'message',
    created_at: '2026-09-29T11:00:00Z', last_read_at: null,
  };
  const content = messageFor('session_message_received', payload, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.match(content.text, /\/c\/abcdefghijklmnop/);
  assert.doesNotMatch(content.text, /private words/i);
  assert.doesNotMatch(content.html, /private words/i);
  assert.equal(isDeliverable(notification, session, now, message), true);
  assert.equal(isDeliverable(notification, session, now, { ...message, last_read_at: message.created_at }), false);
  assert.equal(isDeliverable(notification, session, now, { ...message, sender_id: mentor }), false);
});

test('unread-message reminders are generic and stop once the conversation is read', () => {
  const payload = { session_id: 42, message_id: 9 };
  const message = {
    id: 9, session_id: 42, sender_id: mentee, kind: 'message',
    created_at: '2026-09-27T12:00:00Z', last_read_at: null,
  };
  const first = row('session_message_unread_reminder_24h', mentor, payload, message.created_at);
  const final = row('session_message_unread_reminder_48h', mentor, payload, message.created_at);
  const firstContent = messageFor(first.topic, payload, 'https://ment-labs.com', 'abcdefghijklmnop');
  const finalContent = messageFor(final.topic, payload, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.match(firstContent.subject, /Reminder/);
  assert.match(finalContent.subject, /Final reminder/);
  assert.doesNotMatch(firstContent.text, /private words/i);
  assert.equal(isDeliverable(first, session, now, message), true);
  assert.equal(isDeliverable(final, session, now, message), true);
  assert.equal(isDeliverable(final, session, now, { ...message, last_read_at: '2026-09-28T12:00:00Z' }), false);
});

test('group join notifications contain only a generic review link', () => {
  const payload = { group_id: 7, requester_id: 'requester', group_name: 'Finance Association' };
  const notification = row('group_join_request_received', mentor, payload);
  const content = messageFor('group_join_request_received', payload, 'https://ment-labs.com');
  assert.equal(content.subject, 'A new request to join your MENT group');
  assert.match(content.text, /Finance Association/);
  assert.match(content.text, /https:\/\/ment-labs\.com\/groups/);
  assert.match(content.html, /href="https:\/\/ment-labs\.com\/groups"/);
  assert.equal(isDeliverable(notification, null, now), true);
  assert.equal(isDeliverable(notification, null, now, undefined), true);
});

test('member supplied group names cannot inject markup into email', () => {
  const content = messageFor('group_join_request_received', {
    group_name: '<img src=x onerror="alert(1)">',
  }, 'https://ment-labs.com');
  assert.match(content.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.doesNotMatch(content.html, /<img/);
});

test('reserved and configured test domains never reach the email provider', () => {
  assert.equal(isDeliverableEmail('member@essec.edu', ['ment.io']), true);
  assert.equal(isDeliverableEmail('demo@ment.invalid'), false);
  assert.equal(isDeliverableEmail('demo@example.test'), false);
  assert.equal(isDeliverableEmail('demo@ment.io', ['ment.io']), false);
  assert.equal(isDeliverableEmail('not-an-email'), false);
});

test('meeting times are shown in Paris time, with summer time', () => {
  assert.equal(formatMeetingTime(new Date('2026-11-12T14:30:00Z')), 'Thursday 12 November 2026 at 15:30 CET');
  assert.equal(formatMeetingTime(new Date('2026-07-01T09:05:00Z')), 'Wednesday 1 July 2026 at 11:05 CEST');
  const reminder = messageFor('meeting_reminder', { session_id: 42, scheduled_at: '2026-11-12T14:30:00Z' }, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.match(reminder.text, /Thursday 12 November 2026 at 15:30 CET/);
  assert.doesNotMatch(reminder.text, /GMT|UTC/);
});

test('request email keeps the light fallback and raises dark CTA contrast', () => {
  const msg = messageFor('session_request_received', { session_id: 42 }, 'https://ment-labs.com', 'abcdefghijklmnop');
  assert.match(msg.html, /name="color-scheme" content="light dark"/);
  assert.match(msg.html, /@media \(prefers-color-scheme: dark\)\s*\{[\s\S]*?\.notification-cta\s*\{\s*background-color: #e1ece4 !important;\s*color: #202521 !important;/);
  assert.match(msg.html, /<a class="notification-cta" [^>]*background:#202521;color:#fff/);
  assert.match(msg.html, /@media \(max-width: 480px\)\s*\{\s*\.notification-card\s*\{\s*padding: 20px 16px !important/);
});

test('notification delivery rejects unsent messages even after an abandoned claim is retried', () => {
  const message = { id: 17, session_id: 42, kind: 'message', sender_id: mentee, created_at: '2026-09-29T11:00:00Z' };
  for (const topic of ['session_message_received', 'session_message_unread_reminder_24h', 'session_message_unread_reminder_48h']) {
    const notification = row(topic, mentor, { session_id: 42, message_id: 17 });
    assert.equal(isDeliverable(notification, session, now, message), true);
    assert.equal(isDeliverable(notification, session, now, { ...message, unsent_at: '2026-09-29T11:30:00Z' }), false);
  }
});
