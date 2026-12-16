import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateSession } from '../client/src/api/sessionActions.js';

const date = '2026-09-10T10:00:00Z';
for (const [body, command, args, sync] of [
  [{ edit_request: true, title: 'CV', pre_session_question: 'Review?' }, 'edit_pending_session_request', { p_title: 'CV', p_question: 'Review?' }, false],
  [{ status: 'scheduled' }, 'accept_session', { p_scheduled_at: null }, true],
  [{ status: 'cancelled' }, 'cancel_session', { p_status: 'cancelled' }, true],
  [{ status: 'declined' }, 'cancel_session', { p_status: 'declined' }, false],
  [{ respond_time: false, proposal_revision: 3 }, 'respond_session_time', { p_accept: false, p_proposal_revision: 3 }, false],
  [{ respond_time: true, proposal_revision: 4 }, 'respond_session_time', { p_accept: true, p_proposal_revision: 4 }, true],
  [{ scheduled_at: date }, 'reschedule_session', { p_scheduled_at: date }, false],
  [{ reflection: 'Good', mentee_rating: 4 }, 'save_meeting_feedback', { p_reflection: 'Good', p_rating: 4, p_benefit: null }, false],
  [{ mentor_reflection: null, mentor_rating: 5 }, 'save_meeting_feedback', { p_reflection: null, p_rating: 5, p_benefit: null }, false],
]) {
  test(command + ' ' + JSON.stringify(body), async () => {
    const calls = [];
    const session = { id: 8, scheduled_at: date };
    const db = { rpc(...params) { calls.push(params); return { data: session }; } };
    const result = await updateSession(8, body, db, (...params) => { calls.push(params); return {}; });
    const expected = [[command, { p_session_id: 8, ...args }]];
    if (sync) expected.push(['calendar-provider', { action: 'sync_session_events', session_id: 8 }]);
    assert.deepEqual(calls, expected);
    assert.deepEqual(result, { session, calendarSyncWarning: false });
  });
}

test('calendar retry never repeats the mutation and only warns on persistent failure', async () => {
  for (const failsAgain of [false, true]) {
    let writes = 0, attempts = 0;
    const db = { rpc() { writes++; return { data: { id: 8 } }; } };
    const result = await updateSession(8, { status: 'scheduled' }, db, () => {
      if (++attempts === 1) throw new Error('timeout');
      return { data: { error: failsAgain } };
    });
    assert.equal(writes, 1);
    assert.equal(attempts, 2);
    assert.equal(result.calendarSyncWarning, failsAgain);
  }
});

test('invalid input, refused changes and unscheduled cancellations skip calendar delivery', async () => {
  let attempts = 0;
  const sync = () => { attempts++; return {}; };
  await assert.rejects(updateSession(1, {}, {}, sync), /invalid_feedback/);
  const refused = { rpc: () => ({ error: { message: 'proposal_changed' } }) };
  await assert.rejects(updateSession(1, { respond_time: true }, refused, sync), /proposal_changed/);
  await updateSession(1, { status: 'cancelled' }, { rpc: () => ({ data: {} }) }, sync);
  assert.equal(attempts, 0);
});
