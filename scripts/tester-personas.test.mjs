import test from 'node:test';
import assert from 'node:assert/strict';
import { initialPersonas, personaAction } from '../client/src/lib/testerPersonas.mjs';

for (const requester of ['A', 'B']) {
  const recipient = requester === 'A' ? 'B' : 'A';
  test(`either persona can start a meeting: ${requester}`, () => {
    let state = initialPersonas;
    const apply = (actor, type, extras = {}) => {
      const result = personaAction(state, actor, { type, ...extras });
      state = result.state;
      return result.email?.scenario;
    };
    assert.equal(apply(requester, 'request', { subject: 'Help', text: 'Hello' }), 'request');
    assert.equal(state.unread[recipient], 1);
    assert.equal(apply(requester, 'accept'), undefined);
    assert.equal(state.step, 'pending');
    assert.equal(apply(recipient, 'accept'), 'accepted');
    assert.equal(apply(recipient, 'message', { text: 'Sure!' }), 'message');
    assert.deepEqual(state.messages.map(message => message.actor), [requester, recipient]);
    const time = new Date(Date.now() + 86400000).toISOString();
    assert.equal(apply(recipient, 'propose', { time }), undefined);
    assert.equal(apply(recipient, 'confirm'), undefined);
    assert.equal(apply(requester, 'confirm'), 'scheduled');
    apply(requester, 'propose', { time });
    assert.equal(apply(recipient, 'confirm'), 'rescheduled');
    assert.equal(apply(recipient, 'remind'), 'reminder');
    assert.equal(apply(requester, 'held'), undefined);
    apply(recipient, 'reflect', { text: 'Private B' });
    assert.equal(state.reflections[requester], undefined);
    apply(requester, 'reflect', { text: 'Private A' });
    assert.equal(apply(requester, 'message', { text: 'Follow-up' }), 'message');
    apply(recipient, 'reset');
    assert.equal(state, initialPersonas);
  });
}

test('an opposite persona can decline and only the initiator can withdraw', () => {
  const sent = personaAction(initialPersonas, 'A', { type: 'request', subject: 'Topic', text: 'Hello' }).state;
  assert.equal(personaAction(sent, 'B', { type: 'withdraw' }).state, sent);
  assert.equal(personaAction(sent, 'A', { type: 'withdraw' }).email.scenario, 'withdrawn');
  assert.equal(personaAction(sent, 'B', { type: 'decline' }).email.scenario, 'declined');
});

test('restart is local and emits no email from any stage', () => {
  for (const step of ['new', 'pending', 'accepted', 'scheduled', 'held', 'closed']) {
    const state = { ...initialPersonas, step, requester: 'B', subject: 'Old test', scheduledAt: '2030-01-01',
      proposal: { actor: 'A', time: '2030-01-02' }, messages: [{ actor: 'B', text: 'Old message' }],
      reflections: { B: 'Old note' }, unread: { A: 1, B: 0 } };
    assert.deepEqual(personaAction(state, 'B', { type: 'reset' }), { state: initialPersonas });
    assert.equal(state.subject, 'Old test');
  }
});
