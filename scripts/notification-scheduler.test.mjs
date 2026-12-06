import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const root = new URL('../', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');

test('transactional email delivery uses a private Supabase scheduler token', async () => {
  const migration = await read('supabase/migrations/20261127180000_reliable_notification_delivery.sql');
  const projectConfig = await read('supabase/migrations/20261206101000_notification_scheduler_configuration.sql');
  const worker = await read('supabase/functions/send-notification-outbox/index.ts');
  const config = await read('supabase/config.toml');
  const workflow = await read('.github/workflows/notification-outbox.yml');

  assert.match(migration, /vault\.create_secret/);
  assert.match(migration, /extensions\.gen_random_bytes\(32\)/);
  assert.match(migration, /notification_worker_token_matches/);
  assert.match(migration, /revoke all on function public\.notification_worker_token_matches/);
  assert.match(migration, /grant execute on function public\.notification_worker_token_matches\(text\) to service_role/);
  assert.match(migration, /cron\.schedule\([\s\S]*?'\*\/5 \* \* \* \*'/);
  assert.match(migration, /net\.http_post/);
  assert.match(migration, /X-Notification-Worker-Token/);
  assert.match(projectConfig, /config\.url \|\| '\/functions\/v1\/send-notification-outbox'/);
  assert.doesNotMatch(projectConfig, /vqvjdtnpcamyrqkqsrfb/);
  assert.match(projectConfig, /grant execute on function public\.configure_notification_worker_url\(text\) to service_role/);
  assert.match(worker, /hasWorkerToken/);
  assert.match(worker, /notification_worker_token_matches/);
  assert.match(worker, /hasServiceRole\(req\) && !\(await hasWorkerToken\(req\)\)/);
  assert.match(worker, /token === serviceKey/);
  assert.doesNotMatch(worker, /payload\.role === 'service_role'/);
  assert.match(config, /\[functions\.send-notification-outbox\]\r?\nverify_jwt = false/);
  assert.doesNotMatch(workflow, /schedule:/);
  assert.match(workflow, /workflow_dispatch:/);
});

test('notification scheduler accepts only an explicit project URL', async () => {
  const migration = await read('supabase/migrations/20261206101000_notification_scheduler_configuration.sql');
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(migration.split('select cron.unschedule(')[0]);
    const one = async (url) => (await db.query('select configure_notification_worker_url($1) value', [url])).rows[0].value;
    assert.equal(await one('https://wrong.example.org'), false);
    assert.equal(await one(null), false);
    assert.equal((await db.query('select count(*)::int n from notification_worker_config')).rows[0].n, 0);
    assert.equal(await one('https://abcdefghijklmnopqrst.supabase.co'), true);
    assert.equal((await db.query('select url from notification_worker_config')).rows[0].url, 'https://abcdefghijklmnopqrst.supabase.co');
    assert.equal((await db.query("select has_function_privilege('authenticated','configure_notification_worker_url(text)','EXECUTE') value")).rows[0].value, false);
  } finally { await db.close(); }
});
