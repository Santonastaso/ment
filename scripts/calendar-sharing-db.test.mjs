import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('calendar link publication is atomic, time-bound and private', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table sessions(id bigint primary key, status text, scheduled_at timestamptz, meeting_url text check(meeting_url <> 'invalid'));
      create table calendar_events(session_id bigint, scheduled_for timestamptz, join_url text);
      insert into sessions values (1,'scheduled','2030-01-01',null);
      insert into calendar_events values (1,'2030-01-01','original');
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261229111000_calendar_sharing.sql', import.meta.url), 'utf8'));
    const link = async () => (await db.query('select meeting_url from sessions')).rows[0].meeting_url;
    assert.equal(await link(), 'original');
    await db.exec("update calendar_events set join_url='stale', scheduled_for='2029-01-01'");
    assert.equal(await link(), 'original');
    await db.exec("update calendar_events set join_url='updated', scheduled_for='2030-01-01'");
    assert.equal(await link(), 'updated');
    await assert.rejects(db.exec("update calendar_events set join_url='invalid'"), /check constraint/);
    assert.equal((await db.query('select join_url from calendar_events')).rows[0].join_url, 'updated');
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from calendar_invite_permissions'), /permission denied/);
  } finally {
    await db.close();
  }
});
