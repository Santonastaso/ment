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
    const fetch=async(_url,options)=>{sends.push(JSON.parse(options.body));return {ok:true}};` },
  footer: { js: `export const run=request=>handler(request); export const sent=()=>sends;` },
  plugins: [{ name: 'supabase-stub', setup(builder) {
    builder.onResolve({ filter: /^jsr:@supabase\/supabase-js@2$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const createClient=()=>({
      auth:{getUser:async token=>({data:{user:{id:token==='tester'?'26ec7b71-b3eb-4be4-98be-eb6ff51ab9f3':'another-member',email:'eva@ment.io'}},error:null})},
      from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{deactivated_at:null,notification_email:'verified@essec.edu'},error:null})}),
      rpc:async()=>({data:true,error:null})
    });`, loader: 'js' }));
  } }],
});
const { run, sent } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const request = (token, scenario) => new Request('https://fixture.supabase.co/functions/v1/send-tester-email-previews', {
  method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ scenario }),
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
