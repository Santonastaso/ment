import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261209113000_guard_session_transitions.sql', import.meta.url), 'utf8');
const mentee = '10000000-0000-0000-0000-000000000001';
const mentor = '10000000-0000-0000-0000-000000000002';

test('meeting transitions require an accepted meeting and stop rescheduling after reflection', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.sessions (
        id bigint primary key, mentor_id uuid not null, mentee_id uuid not null,
        status text not null, scheduled_at timestamptz, meeting_url text,
        mentor_completed_at timestamptz, mentee_completed_at timestamptz,
        mentor_reflection text, reflection text, mentor_rating integer, mentee_rating integer,
        last_activity_at timestamptz, duration_minutes int default 60
      );
      create table public.session_messages (session_id bigint, sender_id uuid, kind text, body text);
      create function public.session_payload(p_session public.sessions, p_viewer uuid)
      returns jsonb language sql as $$ select to_jsonb(p_session) $$;
      create function public._recompute_matches_for(p_user uuid)
      returns void language plpgsql as $$ begin end $$;
    `);
    await db.exec(migration);
    await db.exec(`
      create function public.is_active_user() returns boolean language sql as $$ select true $$;
      create function public.record_meeting_benefit(bigint,text) returns void language plpgsql as $$
        begin if $2 = 'invalid' then raise exception 'invalid_answer'; end if; end $$;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261217110000_atomic_meeting_feedback.sql', import.meta.url), 'utf8'));
    await db.query('insert into sessions(id, mentor_id, mentee_id, status) values (1, $1, $2, $3)', [mentor, mentee, 'pending']);
    const complete = () => db.query('select public.complete_session(1, $1, $2)', ['I learned something', 4]);
    const reschedule = () => db.query("select public.reschedule_session(1, now() + interval '2 days')");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [mentee]);
    await assert.rejects(complete(), /invalid_status/);
    await db.exec("update sessions set status = 'scheduled', scheduled_at = now() + interval '1 day' where id = 1");
    await assert.rejects(complete(), /meeting_not_started/);
    await reschedule();
    await db.exec("update sessions set scheduled_at = now() - interval '30 minutes' where id = 1");
    await assert.rejects(complete(), /meeting_not_started/);
    await db.exec("update sessions set scheduled_at = now() - interval '1 hour' where id = 1");
    await assert.rejects(db.query("select save_meeting_feedback(1, 'draft', 3, 'invalid')"), /invalid_answer/);
    assert.equal((await db.query('select mentee_completed_at from sessions')).rows[0].mentee_completed_at, null);
    await complete();
    await assert.rejects(reschedule(), /meeting_already_reflected/);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [mentor]);
    await complete();
    const result = await db.query('select status, reflection as mentee_reflection, mentor_reflection from sessions where id = 1');
    assert.equal(result.rows[0].status, 'completed');
    assert.equal(result.rows[0].mentee_reflection, 'I learned something');
    await db.query('select save_meeting_feedback(1, null, null, null)');
    assert.deepEqual((await db.query('select reflection, mentor_reflection, mentor_rating from sessions')).rows[0],
      { reflection: 'I learned something', mentor_reflection: '', mentor_rating: null });
  } finally {
    await db.close();
  }
});
