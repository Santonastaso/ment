import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL(
  '../supabase/migrations/20261207150000_notify_session_lifecycle_outcomes.sql', import.meta.url,
), 'utf8');
const mentor = '10000000-0000-0000-0000-000000000001';
const mentee = '10000000-0000-0000-0000-000000000002';

test('the other member gets one email for cancellation, request outcomes and time changes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table profiles(id uuid primary key, deactivated_at timestamptz);
      create table sessions(id bigint primary key, mentor_id uuid, mentee_id uuid,
        status text, scheduled_at timestamptz, expired_at timestamptz);
      create table notification_outbox(id bigserial primary key, user_id uuid, channel text,
        topic text, payload jsonb, idempotency_key text unique, status text default 'queued');
      insert into profiles(id) values ('${mentor}'), ('${mentee}');
      create function enqueue_session_notification() returns trigger language plpgsql as
        $$ begin return new; end $$;
      create trigger enqueue_session_notification after insert or update of status on sessions
        for each row execute function enqueue_session_notification();
    `);
    await db.exec(migration);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentor]);
    await db.exec(`insert into sessions(id,mentor_id,mentee_id,status,scheduled_at) values
      (7,'${mentor}','${mentee}','pending','2030-01-02T12:00:00Z'),
      (8,'${mentor}','${mentee}','pending',null),
      (9,'${mentor}','${mentee}','pending',null),
      (10,'${mentor}','${mentee}','pending',null),
      (11,'${mentor}','${mentee}','scheduled','2030-01-02T12:00:00Z'),
      (12,'${mentor}','${mentee}','scheduled',null);
      update sessions set status='scheduled' where id=7;
      update sessions set status='cancelled' where id=7;
      update sessions set status='declined' where id=8;
    `);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentee]);
    await db.exec(`update sessions set status='cancelled' where id=9;
      update sessions set scheduled_at='2030-01-03T12:00:00Z' where id=11;
      update sessions set scheduled_at='2030-01-03T12:00:00Z' where id=11;
      update sessions set scheduled_at='2030-01-04T12:00:00Z' where id=11;`);
    await db.exec("update sessions set scheduled_at='2030-01-05T12:00:00Z' where id=12;");
    await db.exec(`select set_config('request.jwt.claim.sub','',false);
      update sessions set status='cancelled',expired_at=now() where id=10;`);
    const events = (await db.query(`select topic,user_id,payload from notification_outbox
      where topic in ('session_meeting_cancelled','session_request_declined',
        'session_request_withdrawn','session_meeting_rescheduled',
        'session_meeting_time_confirmed') order by id`)).rows;
    assert.deepEqual(events.map(row => [row.topic, row.user_id]), [
      ['session_meeting_cancelled', mentee], ['session_request_declined', mentee],
      ['session_request_withdrawn', mentor], ['session_meeting_rescheduled', mentor],
      ['session_meeting_rescheduled', mentor], ['session_meeting_time_confirmed', mentor],
    ]);
    assert.equal(events[0].payload.actor_id, mentor);
    assert.equal(Date.parse(events[0].payload.scheduled_at), Date.parse('2030-01-02T12:00:00Z'));
    assert.equal(events.every(row => !JSON.stringify(row.payload).includes('body')), true);
    assert.equal((await db.query("select count(*)::int n from notification_outbox where topic='session_request_accepted'")).rows[0].n, 1);
    assert.equal((await db.query("select count(*)::int n from notification_outbox where topic='session_request_received'")).rows[0].n, 4);
  } finally { await db.close(); }
});
