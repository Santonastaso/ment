import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoveryHandler, discoveryFixture, directMatch } from './fixtures/discovery-harness.mjs';

const run = await discoveryHandler();
const firstKey = '8f2eac02-0090-4ae6-8581-378a05299a07';
const secondKey = '8f2eac02-0090-4ae6-8581-378a05299a08';
const plan = { decision: 'ready', search_request: 'Financial modelling' };
async function request(fixture, body) {
  const response = await run(fixture, { action: 'chat', lang: 'en', ...body });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  return data;
}

test('a retry without a thread ID recovers the first committed turn without another model call', async () => {
  const fixture = discoveryFixture({ responses: [plan, plan, directMatch] });
  const payload = { query: 'Financial modelling', client_turn_id: firstKey };
  const first = await request(fixture, payload);
  const before = fixture.calls.length;
  const replay = await request(fixture, payload);
  assert.equal(first.thread_id, firstKey);
  assert.equal(replay.clarification, first.clarification);
  assert.deepEqual(replay.suggestions, first.suggestions);
  assert.equal(replay.thread_id, first.thread_id);
  assert.equal(fixture.calls.length, before);
  assert.equal(fixture.thread.turns.length, 2);
  assert.equal(fixture.thread.turns[0].client_turn_id, firstKey);
  assert.equal(fixture.queries.some(q => q.table === 'discovery_threads' && q.key === 'user_id' && q.value === 'viewer'), true);
});

test('a retry in an existing thread replays the matching result, not the earlier question', async () => {
  const fixture = discoveryFixture({ responses: [plan, plan, directMatch] });
  const first = await request(fixture, { query: 'Financial modelling', client_turn_id: firstKey });
  const payload = { query: 'A student', thread_id: first.thread_id, client_turn_id: secondKey };
  const result = await request(fixture, payload);
  const before = fixture.calls.length;
  const replay = await request(fixture, payload);
  assert.deepEqual(replay.matches, result.matches);
  assert.equal(replay.message, result.message);
  assert.equal(replay.resolved_request, result.resolved_request);
  assert.equal(fixture.thread.turns.filter(turn => turn.client_turn_id === secondKey).length, 1);
  assert.equal(fixture.calls.length, before);
});

test('an old retry key cannot represent a changed query', async () => {
  const fixture = discoveryFixture({ responses: [plan, plan, directMatch] });
  await request(fixture, { query: 'Financial modelling', client_turn_id: firstKey });
  const before = fixture.calls.length;
  const conflict = await run(fixture, { action: 'chat', query: 'Marketing', client_turn_id: firstKey });
  assert.equal(conflict.status, 409);
  assert.equal(fixture.thread.turns.length, 2);
  assert.equal(fixture.calls.length, before);
});

test('a different member cannot replay a saved search by its key', async () => {
  const fixture = discoveryFixture({ responses: [plan, plan, plan, directMatch] });
  await request(fixture, { query: 'Financial modelling', client_turn_id: firstKey });
  const firstThread = structuredClone(fixture.thread);
  fixture.user.id = 'other-viewer';
  const response = await run(fixture, { action: 'chat', query: 'Financial modelling', client_turn_id: firstKey });
  assert.ok(response.status >= 400);
  const body = await response.json();
  assert.equal(body.thread_id, undefined);
  assert.equal(body.clarification, undefined);
  assert.deepEqual(fixture.thread, firstThread);
});
