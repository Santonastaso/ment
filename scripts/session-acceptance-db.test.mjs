import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261207110000_accept_stale_proposed_time.sql', import.meta.url), 'utf8');
const mentor = '10000000-0000-0000-0000-000000000001';
const mentee = '10000000-0000-0000-0000-000000000002';

test('accepting an open request never confirms a time that has passed', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table sessions(id bigint primary key, mentor_id uuid, mentee_id uuid,
        status text, scheduled_at timestamptz, meeting_url text, request_expires_at timestamptz,
        mentor_completed_at timestamptz, mentee_completed_at timestamptz,
        created_at timestamptz default now(), last_activity_at timestamptz);
      create table session_messages(session_id bigint, sender_id uuid, kind text, body text);
      create function session_payload(s sessions, viewer uuid) returns jsonb language sql stable as
        $$ select to_jsonb(s) $$;
    `);
    await db.exec(migration);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentor]);
    await db.query(`insert into sessions(id,mentor_id,mentee_id,status,scheduled_at,request_expires_at)
      values (1,$1,$2,'pending',now()-interval '1 hour',now()+interval '1 day'),
        (2,$1,$2,'pending',now()+interval '1 day',now()+interval '2 days'),
        (3,$1,$2,'pending',now()-interval '1 day',now()-interval '1 minute')`, [mentor, mentee]);
    const stale = (await db.query('select accept_session(1) value')).rows[0].value;
    assert.equal(stale.status, 'scheduled');
    assert.equal(stale.scheduled_at, null);
    assert.ok(stale.meeting_url, 'acceptance retains the meeting link');
    const future = (await db.query('select accept_session(2) value')).rows[0].value;
    assert.ok(new Date(future.scheduled_at).getTime() > Date.now());
    await assert.rejects(db.query('select accept_session(3)'), /request_expired/);
    assert.equal((await db.query("select status from sessions where id=3")).rows[0].status, 'pending');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentee]);
    await assert.rejects(db.query('select accept_session(3)'), /forbidden/);
    assert.equal((await db.query('select count(*)::int n from session_messages')).rows[0].n, 2);
    await db.query('update sessions set mentee_completed_at=now() where id=1');
    await assert.rejects(db.query('select cancel_session(1)'), /meeting_already_reflected/);
    assert.equal((await db.query('select status from sessions where id=1')).rows[0].status, 'scheduled');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentor]);
    assert.equal((await db.query('select cancel_session(2) value')).rows[0].value.status, 'cancelled');
  } finally { await db.close(); }
});
