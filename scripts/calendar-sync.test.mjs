import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../client/package.json', import.meta.url))('esbuild');
const secret = 'local-test-calendar-secret-32-bytes';

async function handler(configured = true) {
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('../supabase/functions/calendar-provider/index.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node',
    banner: { js: `const Deno = { serve: fn => { globalThis.__calendarHandler = fn; }, env: { get: key => ({ SUPABASE_URL: 'https://fixture.test', SUPABASE_ANON_KEY: 'anon', APP_ORIGIN: '${configured ? 'https://fixture.test' : ''}', CALENDAR_TOKEN_ENCRYPTION_KEY: '${secret}', GOOGLE_CLIENT_ID: 'fixture-client', GOOGLE_CLIENT_SECRET: 'fixture-secret' })[key] || '' } };
      const fetch = (...args) => globalThis.__calendarFixture.fetch(...args);` },
    plugins: [{ name: 'calendar-auth-fixture', setup(builder) {
      builder.onResolve({ filter: /_shared\/index\.ts$/ }, () => ({ path: 'auth', namespace: 'calendar-fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'calendar-fixture' }, () => ({
        contents: `export const corsHeaders = {};
          export const jsonOk = (value, status = 200) => Response.json(value, { status });
          export const jsonError = (error, status = 400) => Response.json({ error }, { status });
          export const adminClient = () => globalThis.__calendarFixture.ctx.sb;
          export const requireUser = async () => globalThis.__calendarFixture.ctx;`, loader: 'js',
      }));
    } }],
  });
  await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}#${Math.random()}`);
  return globalThis.__calendarHandler;
}

async function encryptedToken(value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(secret);
  const keyBytes = await crypto.subtle.digest('SHA-256', bytes);
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value)));
  return `${Buffer.from(iv).toString('base64')}.${Buffer.from(ciphertext).toString('base64')}`;
}

test('cancelling a meeting deletes its external event even without a scheduled date', async () => {
  const run = await handler();
  const mutations = [];
  const session = { id: 1, mentor_id: 'mentor', mentee_id: 'mentee', status: 'cancelled', scheduled_at: null, meeting_url: 'https://join.test' };
  const event = { id: 5, provider: 'google', owner_id: 'mentor', external_event_id: 'external', join_url: 'https://join.test' };
  const connection = { token_ciphertext: await encryptedToken('access-token'), token_expires_at: '2099-01-01T00:00:00Z' };
  globalThis.__calendarFixture = {
    ctx: { user: { id: 'mentee' }, sb: { from(table) {
      let action = 'select';
      let value;
      const query = {
        select() { return this; },
        eq() { return this; },
        update(next) { action = 'update'; value = next; return this; },
        delete() { action = 'delete'; return this; },
        async maybeSingle() { return { data: table === 'sessions' ? session : connection, error: null }; },
        then(resolve) {
          if (action !== 'select') mutations.push({ table, action, value });
          return Promise.resolve(resolve(action === 'select' ? { data: [event], error: null } : { error: null }));
        },
      };
      return query;
    } } },
    fetch: async (url, options) => {
      assert.match(url, /\/events\/external/);
      assert.equal(options.method, 'DELETE');
      assert.equal(options.headers.Authorization, 'Bearer access-token');
      return new Response(null, { status: 204 });
    },
  };
  const response = await run(new Request('https://fixture.invalid/calendar', { method: 'POST', body: JSON.stringify({ action: 'sync_session_events', session_id: 1 }) }));
  assert.equal(response.status, 200);
  assert.ok(mutations.some(row => row.table === 'calendar_events' && row.action === 'delete'));
  assert.ok(mutations.some(row => row.table === 'sessions' && row.action === 'update' && row.value.meeting_url === null));
  delete globalThis.__calendarFixture;
  delete globalThis.__calendarHandler;
});

test('event creation stops if a refreshed OAuth token cannot be saved', async () => {
  const run = await handler();
  const session = { id: 2, mentor_id: 'mentor', mentee_id: 'mentee', status: 'scheduled', scheduled_at: '2026-10-10T10:00:00Z', duration_minutes: 60, title: 'Session', pre_session_question: '' };
  const connection = { refresh_ciphertext: await encryptedToken('refresh-token'), token_expires_at: '2000-01-01T00:00:00Z' };
  const mutations = [];
  const calls = [];
  globalThis.__calendarFixture = {
    ctx: { user: { id: 'mentor' }, sb: {
      auth: { admin: { getUserById: async () => ({ data: { user: { email: 'member@example.test' } } }) } },
      rpc: async () => ({ data: 'lease', error: null }),
      from(table) {
        let action = 'select';
        const query = {
          select() { return this; },
          eq() { return this; },
          update() { action = 'update'; return this; },
          delete() { action = 'delete'; return this; },
          upsert() { action = 'upsert'; return this; },
          order() { return this; },
          limit() { return this; },
          async maybeSingle() {
            return { data: table === 'sessions' ? session : table === 'calendar_connections' ? connection : null, error: null };
          },
          then(resolve) {
            if (table === 'calendar_invite_permissions') return resolve({ data: [{ user_id: 'mentor' }, { user_id: 'mentee' }] });
            mutations.push({ table, action });
            return Promise.resolve(resolve({ error: table === 'calendar_connections' && action === 'update' ? new Error('write failed') : null }));
          },
        };
        return query;
      },
    } },
    fetch: async (url) => {
      calls.push(url);
      assert.match(url, /oauth2\.googleapis\.com\/token/);
      return Response.json({ access_token: 'new-access-token', refresh_token: 'rotated-refresh-token', expires_in: 3600 });
    },
  };
  const response = await run(new Request('https://fixture.invalid/calendar', {
    method: 'POST', body: JSON.stringify({ action: 'create_event', session_id: 2, provider: 'google' }),
  }));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, 'calendar_connection_save_failed');
  assert.equal(calls.length, 1, 'must not create an external event with an unsaved rotated token');
  assert.ok(mutations.some(row => row.table === 'calendar_event_claims' && row.action === 'delete'));
  delete globalThis.__calendarFixture;
  delete globalThis.__calendarHandler;
});

test('personal calendar export preserves UTC, duration and the join link without issuing an invite', async () => {
  const { buildSessionIcs } = await import('../client/src/lib/ics.js');
  const ics = buildSessionIcs({
    id: 23, scheduled_at: '2026-12-14T17:00:00+01:00', duration_minutes: 30,
    title: 'Career planning', meeting_url: 'https://meet.google.com/example',
  }, { name: 'Mentor' }, { name: 'Student' });
  assert.match(ics, /DTSTART:20261214T160000Z/);
  assert.match(ics, /DTEND:20261214T163000Z/);
  assert.ok(ics.includes('URL:https://meet.google.com/example'));
  assert.doesNotMatch(ics, /METHOD:REQUEST|ATTENDEE|ORGANIZER|mailto:/);
});

test('calendar status shares the join link with participants and the event link only with its owner', async t => {
  const run = await handler();
  const user = { id: 'mentor' };
  const session = { mentor_id: 'mentor', mentee_id: 'mentee', status: 'scheduled', scheduled_at: '2030-01-01T12:00:00Z' };
  const event = { owner_id: 'mentor', join_url: 'https://join.test', html_url: 'https://calendar.test' };
  globalThis.__calendarFixture = { ctx: { user, sb: { from(table) {
    return {
      select() { return this; },
      eq(column, value) {
        if (table === 'calendar_connections') return { data: [] };
        if (column === 'scheduled_for') assert.equal(value, session.scheduled_at);
        return this;
      },
      order() { return this; },
      limit() { return this; },
      maybeSingle() { return { data: table === 'sessions' ? session : event }; },
    };
  } } } };
  t.after(() => {
    delete globalThis.__calendarFixture;
    delete globalThis.__calendarHandler;
  });
  const status = () => run(new Request('https://fixture.invalid/calendar', {
    method: 'POST', body: JSON.stringify({ action: 'status', session_id: 1 }),
  }));
  assert.equal((await (await status()).json()).event.html_url, event.html_url);
  user.id = 'mentee';
  assert.deepEqual((await (await status()).json()).event, { reused: true, join_url: event.join_url, html_url: null });
  user.id = 'other';
  assert.equal((await status()).status, 404);
});

test('calendar worker checks readiness before claiming pending jobs', async () => {
  let claimed = 0;
  globalThis.__calendarFixture = {
    ctx: { sb: { rpc: async () => { claimed++; return { data: [] }; } } },
    fetch: async (url, init) => {
      assert.equal(url, 'https://fixture.test/rest/v1/rpc/is_calendar_worker');
      assert.equal(init.headers.apikey, 'anon');
      return Response.json(init.headers.authorization === 'Bearer worker');
    },
  };
  for (const ready of [false, true]) {
    const run = await handler(ready);
    const call = (action, token = 'worker') => run(new Request('https://fixture.invalid/calendar', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify({ action }),
    }));
    assert.equal((await call('sync_status', 'member')).status, 403);
    assert.equal((await call('drain_sync_queue', 'member')).status, 403);
    assert.deepEqual((await (await call('sync_status')).json()).providers, ready ? ['google'] : []);
    assert.equal((await call('drain_sync_queue')).status, ready ? 200 : 503);
    assert.equal(claimed, ready ? 1 : 0);
  }
});

test('shared invites need both approvals and reconcile a recovered Google event before saving', async () => {
  const run = await handler();
  const rows = {
    sessions: { id: 1, mentor_id: 'mentor', mentee_id: 'mentee', status: 'scheduled', scheduled_at: '2098-01-02T09:00:00.000Z', pre_session_question: 'Private question' },
    calendar_invite_permissions: [{ user_id: 'mentor' }],
    calendar_connections: { token_ciphertext: await encryptedToken('access'), token_expires_at: '2099-01-01T00:00:00Z' },
  };
  const calls = [];
  const sb = {
    rpc: async () => ({ data: 'lease' }),
    auth: { admin: { getUserById: async id => ({ data: { user: { email: id + '@example.test' } } }) } },
    from(table) {
      const query = {
        select: () => query, eq: () => query, order: () => query, limit: () => query, delete: () => query,
        maybeSingle: async () => ({ data: rows[table] }),
        then(resolve) { resolve({ data: rows[table] }); },
        upsert: async value => { calls.push(['save', value.scheduled_for]); return {}; },
      };
      return query;
    },
  };
  globalThis.__calendarFixture = {
    ctx: { user: { id: 'mentor' }, sb },
    fetch: async (_, { method = 'GET', body }) => {
      calls.push([method, JSON.parse(body || '{}')]);
      if (method === 'POST') return new Response(null, { status: 409 });
      return Response.json({ id: 'ment1', hangoutLink: 'https://meet.google.com/example', start: { dateTime: '2098-01-01T09:00:00Z' } });
    },
  };
  const send = () => run(new Request('https://fixture.test', {
    method: 'POST', body: JSON.stringify({ action: 'create_event', provider: 'google', session_id: 1 }),
  }));
  assert.equal((await send()).status, 409);
  assert.deepEqual(calls, []);
  rows.calendar_invite_permissions.push({ user_id: 'mentee' });
  assert.equal((await send()).status, 201);
  assert.deepEqual(calls.map(([method]) => method), ['POST', 'GET', 'PATCH', 'save']);
  assert.doesNotMatch(JSON.stringify(calls), /Private question/);
  assert.equal(calls[2][1].start.dateTime, rows.sessions.scheduled_at);
  assert.equal(calls[3][1], rows.sessions.scheduled_at);
});
