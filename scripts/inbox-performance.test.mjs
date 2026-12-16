import test from 'node:test';
import assert from 'node:assert/strict';
import { indexConversations, visibleThreads, conversationUnreadCount, CONVERSATION_FILTERS } from '../client/src/lib/conversations.ts';
import { createSessionReader } from '../client/src/api/sessions.js';
import { attachSkillEvidence } from '../client/src/lib/profile.mjs';

test('2,000 sessions are grouped without rescanning all participants for each row or filter', () => {
  let reads = 0;
  const sessions = Array.from({ length: 2000 }, (_, id) => ({
    id, get mentor_id() { reads++; return 'peer-' + id % 1000; },
    mentee_id: 'me', conversation_archived: false, status: 'scheduled',
    scheduled_at: '2030-01-01', created_at: '2026-01-01',
  }));
  const { threads, bySession } = indexConversations(sessions, 'me', Date.parse('2026-05-01'));
  assert.equal(threads.length, 1000);
  assert.equal(bySession.get(1), bySession.get(1001));
  assert.equal(conversationUnreadCount(bySession.get(1).history, { 1: 2, 1001: 3 }), 5);
  for (const { key } of CONVERSATION_FILTERS) {
    const rows = visibleThreads(threads, [], key);
    assert.equal(rows.length, ['all', 'scheduled'].includes(key) ? 1000 : 0);
  }
  // An operation budget is deterministic even on a busy CI runner.
  assert.ok(reads <= sessions.length * 3, 'participant lookups exceeded the linear budget');
});

test('one inbox call and one self lookup cover all peers, including redacted ones', async () => {
  let queries = 0;
  const sessions = Array.from({ length: 500 }, (_, id) => ({
    id, mentor_id: String(id % 100), mentee_id: 'me', mentor_reflection: 'private', reflection: 'mine',
  }));
  const peers = Object.fromEntries(sessions.map(s => [s.mentor_id, s.mentor_id === '0' ? null : { name: 'Peer' }]));
  const reader = createSessionReader({
    async rpc(name) {
      assert.equal(name, 'my_inbox');
      queries++;
      return { data: { sessions, peers } };
    },
    from(table) { assert.equal(table, 'profiles'); return this; },
    select() { return this; },
    eq(key, id) { assert.equal(id, 'me'); return this; },
    async single() { queries++; return { data: { name: 'Viewer' } }; },
  });
  const result = await reader.loadInbox('me');
  assert.equal(queries, 2);
  assert.equal(result.length, sessions.length);
  assert.equal(result[0].mentor, null);
  assert.equal(result[1].mentor.name, 'Peer');
  assert.equal(result[1].mentor_reflection, undefined);
  assert.equal(result[1].reflection, 'mine');
});

test('skill evidence preserves order and avoids mutating profile data', () => {
  const profile = { skills: [{ id: 1 }, { id: 2 }] };
  const evidence = [{ skill_id: 1, id: 10 }, { skill_id: 1, id: 11 }];
  const enriched = attachSkillEvidence(profile, evidence);
  assert.deepEqual(enriched.skills[0].evidence, evidence);
  assert.equal(enriched.skillProgress[1].session_count, 0);
  assert.equal(profile.skills[0].evidence, undefined);
});
