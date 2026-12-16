import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../client/package.json', import.meta.url))('esbuild');

test('transient session and recipient failures requeue mail without using the login address', async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../supabase/functions/send-notification-outbox/index.ts', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'node',
    banner: { js: `const Deno = { serve: fn => globalThis.worker = fn,
      env: { get: key => key === 'APP_ORIGIN' ? 'https://example.test' : 'fixture' } };
      const fetch = () => { globalThis.sent++; return Response.json({}); };` },
    plugins: [{ name: 'fixture', setup(builder) {
      builder.onResolve({ filter: /^jsr:/ }, () => ({ path: 'stub', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const createClient = () => globalThis.db;', loader: 'js',
      }));
    } }],
  });
  const updates = [];
  let unavailable;
  globalThis.sent = 0;
  globalThis.db = {
    rpc: async () => ({}),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'login@example.test' } } }) } },
    from(table) {
      return {
        select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; },
        lt() { return {}; },
        update(value) { updates.push(value); return this; },
        limit() { return { data: [{ id: 1, attempts: 0, user_id: 'mentor', topic: 'session_request_received',
          payload: { session_id: 1 }, created_at: new Date().toISOString() }] }; },
        maybeSingle() {
          if (table === unavailable) return { error: { code: 'timeout' }, data: null };
          return { data: table === 'sessions' ? { mentor_id: 'mentor', status: 'pending', route_token: 'abcdefghijklmnop' } : { id: 1 } };
        },
      };
    },
  };
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  for (unavailable of ['sessions', 'profiles']) {
    const response = await globalThis.worker(new Request('https://example.test', {
      method: 'POST', headers: { authorization: 'Bearer fixture' },
    }));
    assert.equal(response.status, 502);
    assert.equal(updates.at(-1).status, 'queued');
    assert.match(updates.at(-1).last_error, /lookup_failed/);
    assert.equal(globalThis.sent, 0);
  }
});
