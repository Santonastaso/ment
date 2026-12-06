import assert from 'node:assert/strict';
import test from 'node:test';
import { initialTesterJourney, testerJourneyReducer } from '../client/src/lib/testerJourney.mjs';

const move = (state, type, extras = {}) => testerJourneyReducer(state, { type, ...extras });

test('solo journey only advances through valid two-person actions', () => {
  let state = initialTesterJourney;
  assert.equal(move(state, 'ACCEPT'), state, 'a recipient cannot accept a nonexistent request');
  assert.equal(move(state, 'SEND_REQUEST', { subject: ' ', message: 'Hello' }), state);
  state = move(state, 'SEND_REQUEST', { subject: ' Finance ', message: ' Can we meet? ' });
  assert.deepEqual([state.step, state.subject, state.message], ['response', 'Finance', 'Can we meet?']);
  assert.equal(move(state, 'CONFIRM_TIME'), state, 'a date cannot be confirmed before acceptance');
  state = move(state, 'ACCEPT');
  assert.equal(move(state, 'PROPOSE_TIME', { value: '2020-01-01T10:00' }), state, 'past times are rejected');
  const future = new Date(Date.now() + 2 * 86400000).toISOString();
  state = move(state, 'PROPOSE_TIME', { value: future });
  assert.equal(state.step, 'confirm');
  assert.equal(move(state, 'MARK_HELD'), state, 'meeting cannot happen before both accept the time');
  state = move(state, 'CONFIRM_TIME');
  state = move(state, 'MARK_HELD');
  assert.equal(move(state, 'SAVE_REFLECTION', { value: ' ' }), state);
  state = move(state, 'SAVE_REFLECTION', { value: 'Useful advice' });
  assert.equal(state.step, 'other');
  state = move(state, 'COMPLETE_OTHER');
  state = move(state, 'SEND_FOLLOWUP', { value: 'Thank you' });
  assert.equal(state.step, 'done');
  assert.deepEqual(move(state, 'RESET'), initialTesterJourney);
});

test('a declined request returns to the editable request', () => {
  const sent = move(initialTesterJourney, 'SEND_REQUEST', { subject: 'Advice', message: 'Hello' });
  assert.equal(move(move(sent, 'DECLINE'), 'RETRY').step, 'request');
});
