import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../client/package.json', import.meta.url))('esbuild');
const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../supabase/functions/send-notification-outbox/index.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'node',
  banner: { js: `let handler, workerCalls = 0;
    const Deno = {env:{get:key=>({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'real-service-secret',RESEND_API_KEY:'resend-fixture',NOTIFICATION_FROM_EMAIL:'MENT <test@example.org>',APP_ORIGIN:'https://ment.example.org'})[key]},serve:fn=>{handler=fn}};` },
  footer: { js: `export const run = request => handler(request); export const calls = () => workerCalls;` },
  plugins: [{ name: 'supabase-stub', setup(builder) {
    builder.onResolve({ filter: /^jsr:@supabase\/supabase-js@2$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const createClient=()=>({
      rpc:async(name,args)=>{workerCalls++;return {data:name==='notification_worker_token_matches'&&args.p_token==='real-worker-token',error:null}},
      from:()=>{const query={update(){return this},select(){return this},eq(){return this},lt(){return this},lte(){return this},order(){return this},limit(){return Promise.resolve({data:[],error:null})},then(resolve){return Promise.resolve({error:null}).then(resolve)}};return query}
    });`, loader: 'js' }));
  } }],
});
const { run, calls } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

test('an unsigned service-role claim cannot invoke the notification worker', async () => {
  const forged = `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
  const response = await run(new Request('https://fixture.supabase.co/functions/v1/send-notification-outbox', {
    method: 'POST', headers: { authorization: `Bearer ${forged}` },
  }));
  assert.equal(response.status, 403);
  assert.equal(calls(), 0, 'unverified claims must not reach privileged RPCs');
});

test('the exact service secret and Vault token can invoke the worker', async () => {
  for (const headers of [
    { authorization: 'Bearer real-service-secret' },
    { 'x-notification-worker-token': 'real-worker-token' },
  ]) {
    const response = await run(new Request('https://fixture.supabase.co/functions/v1/send-notification-outbox', {
      method: 'POST', headers,
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { sent: 0, failed: 0 });
  }
});
