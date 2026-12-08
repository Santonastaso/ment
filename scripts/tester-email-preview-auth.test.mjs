import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { build } = createRequire(new URL('../client/package.json', import.meta.url))('esbuild');
const bundled = await build({
  entryPoints: [fileURLToPath(new URL('../supabase/functions/send-tester-email-previews/index.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'node',
  banner: { js: `let handler; const sends=[];
    const Deno={env:{get:key=>({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'service-fixture',RESEND_API_KEY:'resend-fixture',NOTIFICATION_FROM_EMAIL:'MENT <team@example.org>',APP_ORIGIN:'https://ment.example.org'})[key]},serve:fn=>{handler=fn}};
    const fetch=async(_url,options)=>{sends.push({...JSON.parse(options.body), key:options.headers['Idempotency-Key']});return {ok:true}};` },
  footer: { js: `export const run=request=>handler(request); export const sent=()=>sends;` },
  plugins: [{ name: 'supabase-stub', setup(builder) {
    builder.onResolve({ filter: /^jsr:@supabase\/supabase-js@2$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const createClient=()=>({
      auth:{getUser:async token=>({data:{user:{id:({'tester':'26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3','francesco':'29ca4fa4-fa60-4693-b100-1910efd45f09','pietro':'04c047eb-aa6c-43f4-bc54-c18e84e2f88e'})[token]||'another-member',email:'eva@ment.io'}},error:null})},
      from:()=>({select(){return this},eq(_column,id){this.id=id;return this},maybeSingle:async function(){return {data:{deactivated_at:null,notification_email:this.id==='29ca4fa4-fa60-4693-b100-1910efd45f09'?'francesco@example.org':this.id==='04c047eb-aa6c-43f4-bc54-c18e84e2f88e'?'pietro@example.org':'verified@essec.edu'},error:null}}}),
      rpc:async()=>({data:true,error:null})
    });`, loader: 'js' }));
  } }],
});
const { run, sent } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const request = (token, scenario, extras = {}) => new Request('https://fixture.supabase.co/functions/v1/send-tester-email-previews', {
  method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ scenario, ...extras }),
});

test('only named testers can send previews, and both copies go to their own verified address', async () => {
  assert.equal((await run(request('ordinary', 'scheduled'))).status, 403);
  assert.equal(sent().length, 0);
  assert.equal((await run(request('tester', 'invalid'))).status, 400);
  assert.equal(sent().length, 0);
  const response = await run(request('tester', 'cancelled'));
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { sent: 2, email: 'verified@essec.edu' });
  assert.deepEqual(sent().map(mail => mail.to), [['verified@essec.edu'], ['verified@essec.edu']]);
  assert.match(sent()[0].subject, /^\[TEST · requester\]/);
  assert.match(sent()[1].subject, /^\[TEST · recipient\]/);
});

test('A/B mail is restricted to the two account IDs and each mailbox stays separate', async () => {
  const before = sent().length;
  const extras = {
    requester: 'B', actor: 'A', deliveryId: 'b0eecac4-54d6-4b9c-8ed1-19ebeee5ee35',
    scheduledAt: '2026-12-30T12:00:00Z', email: 'not-the-tester@example.org',
    text: 'Private test chat text',
  };
  for (const token of ['ordinary', 'tester']) {
    assert.equal((await run(request(token, 'scheduled', extras))).status, 403);
  }
  assert.equal((await run(request('pietro', 'request', extras))).status, 400);
  assert.equal((await run(request('pietro', 'toString', extras))).status, 400);
  assert.equal(sent().length, before);
  for (const tester of ['francesco', 'pietro']) {
    const result = await run(request(tester, 'scheduled', extras));
    assert.equal(result.status, 202);
    assert.deepEqual(await result.json(), { sent: 2, email: tester + '@example.org' });
  }
  const copies = sent().slice(before);
  assert.deepEqual(copies.map(mail => mail.to[0]), [
    'francesco@example.org', 'francesco@example.org', 'pietro@example.org', 'pietro@example.org',
  ]);
  assert.deepEqual(copies.map(mail => mail.subject.match(/_([AB])/)?.[1]), ['B', 'A', 'B', 'A']);
  assert.notEqual(copies[0].key, copies[1].key);
  assert.notEqual(copies[0].key, copies[2].key);
  await run(request('francesco', 'scheduled', extras));
  assert.equal(sent().at(-2).key, copies[0].key, 'retries reuse the provider key');
  assert.match(copies[0].text, /#tester-personas/);
  assert.doesNotMatch(JSON.stringify(copies), /Private test chat text|not-the-tester/);
  await run(request('pietro', 'message', extras));
  assert.match(sent().at(-1).subject, /^\[TEST · _B · requester\]/);
});
