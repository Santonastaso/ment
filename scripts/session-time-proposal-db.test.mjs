import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL(
  '../supabase/migrations/20261209120000_agree_meeting_time_and_follow_up.sql', import.meta.url,
), 'utf8');
const binding = await readFile(new URL('../supabase/migrations/20261210153000_bind_meeting_time_response.sql', import.meta.url), 'utf8');
const mentor = '10000000-0000-0000-0000-000000000001';
const mentee = '10000000-0000-0000-0000-000000000002';
const organization = '10000000-0000-0000-0000-000000000003';

test('a meeting time changes only after the other person accepts; own reflection releases follow-up', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${mentor}'), ('${mentee}');
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.organizations(id uuid primary key, pending_request_limit int,
        incoming_request_limit int, request_cooldown_days int);
      insert into public.organizations values ('${organization}', 20, 20, 7);
      create table public.profiles(id uuid primary key, organization_id uuid, admin_scope text,
        deactivated_at timestamptz, role text);
      insert into public.profiles values
        ('${mentor}', '${organization}', 'none', null, 'alumnus'),
        ('${mentee}', '${organization}', 'none', null, 'student');
      create table public.sessions(
        id bigint generated always as identity primary key, mentor_id uuid, mentee_id uuid,
        connection_id bigint, route_token text, title text, scheduled_at timestamptz,
        duration_minutes int, status text, pre_session_question text, outbound_message text,
        meeting_url text, follow_up_intent text, accepted_at timestamptz, occurred_at timestamptz,
        last_activity_at timestamptz, reflection text, mentor_reflection text,
        mentee_rating int, mentor_rating int, mentee_completed_at timestamptz,
        mentor_completed_at timestamptz, mentee_acknowledged_at timestamptz,
        topics jsonb, created_at timestamptz default now(), request_expires_at timestamptz);
      create table public.session_messages(session_id bigint, sender_id uuid, kind text, body text);
      create table public.notification_outbox(user_id uuid, channel text, topic text,
        payload jsonb, idempotency_key text unique);
      create function public.is_currently_available_mentor(uuid) returns boolean language sql as $$ select true $$;
      create function public.is_active_connection(public.sessions) returns boolean language sql as $$ select true $$;
    `);
    await db.exec(migration);
    await db.exec(binding);
    await db.exec('create trigger pm_session_guard before insert or update on public.sessions for each row execute function public.pm_session_guard()');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentor]);
    await db.exec(`insert into sessions(mentor_id,mentee_id,status,scheduled_at)
      values ('${mentor}','${mentee}','scheduled','2030-01-02T12:00:00Z')`);
    const id = (await db.query('select id from sessions')).rows[0].id;
    await db.query('select public.reschedule_session($1,$2)', [id, '2030-01-03T12:00:00Z']);
    let row = (await db.query('select scheduled_at,proposed_time_at,proposed_time_by from sessions where id=$1', [id])).rows[0];
    assert.equal(Date.parse(row.scheduled_at), Date.parse('2030-01-02T12:00:00Z'));
    assert.equal(Date.parse(row.proposed_time_at), Date.parse('2030-01-03T12:00:00Z'));
    assert.equal(row.proposed_time_by, mentor);
    assert.deepEqual((await db.query('select topic,user_id from notification_outbox')).rows,
      [{ topic: 'session_meeting_time_proposed', user_id: mentee }]);
    const revision = async () => (await db.query('select proposal_revision from sessions where id=$1', [id])).rows[0].proposal_revision;
    const first = await revision();
    assert.ok(first);
    await assert.rejects(db.query('select public.respond_session_time($1,true,$2)', [id, first]), /forbidden/);
    await db.query('select public.reschedule_session($1,$2)', [id, '2030-01-05T12:00:00Z']);
    await db.query('select public.reschedule_session($1,$2)', [id, '2030-01-03T12:00:00Z']);
    const current = await revision();
    assert.notEqual(first, current);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentee]);
    await assert.rejects(db.query('select public.respond_session_time($1,true)', [id]), /proposal_changed/);
    await assert.rejects(db.query('select public.respond_session_time($1,true,$2)', [id, first]), /proposal_changed/);
    assert.equal(await revision(), current);
    await db.query('select public.respond_session_time($1,true,$2)', [id, current]);
    await assert.rejects(db.query('select public.respond_session_time($1,true,$2)', [id, current]), /proposal_changed/);
    assert.equal((await db.query("select count(*)::int n from session_messages where body='Meeting time confirmed.'")).rows[0].n, 1);
    row = (await db.query('select scheduled_at,proposed_time_at from sessions where id=$1', [id])).rows[0];
    assert.equal(Date.parse(row.scheduled_at), Date.parse('2030-01-03T12:00:00Z'));
    assert.equal(row.proposed_time_at, null);
    await db.query('select public.reschedule_session($1,$2)', [id, '2030-01-04T12:00:00Z']);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentor]);
    await db.query('select public.respond_session_time($1,false,$2)', [id, await revision()]);
    row = (await db.query('select scheduled_at,proposed_time_at from sessions where id=$1', [id])).rows[0];
    assert.equal(Date.parse(row.scheduled_at), Date.parse('2030-01-03T12:00:00Z'));
    assert.equal(row.proposed_time_at, null);
    assert.deepEqual((await db.query('select topic,user_id from notification_outbox order by topic')).rows.map(r => r.topic).sort(),
      ['session_meeting_time_declined', ...Array(4).fill('session_meeting_time_proposed')].sort());
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [mentee]);
    await assert.rejects(db.query('select public.request_session($1,$2)', [mentor, 'Follow-up']), /active_session_exists/);
    await db.query('update sessions set mentee_completed_at=now() where id=$1', [id]);
    await db.query('select public.request_session($1,$2)', [mentor, 'Follow-up']);
    assert.equal((await db.query("select count(*)::int n from sessions where status='pending'")).rows[0].n, 1);
    await assert.rejects(db.query('select public.request_session($1,$2)', [mentor, 'Another follow-up']), /active_session_exists/);
  } finally { await db.close(); }
});
