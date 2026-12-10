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
        last_activity_at timestamptz
      );
      create table public.session_messages (session_id bigint, sender_id uuid, kind text, body text);
      create function public.session_payload(p_session public.sessions, p_viewer uuid)
      returns jsonb language sql as $$ select to_jsonb(p_session) $$;
      create function public._recompute_matches_for(p_user uuid)
      returns void language plpgsql as $$ begin end $$;
    `);
    await db.exec(migration);
    await db.query('insert into sessions(id, mentor_id, mentee_id, status) values (1, $1, $2, $3)', [mentor, mentee, 'pending']);
    const complete = () => db.query('select public.complete_session(1, $1, $2)', ['I learned something', 4]);
    const reschedule = () => db.query("select public.reschedule_session(1, now() + interval '2 days')");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [mentee]);
    await assert.rejects(complete(), /invalid_status/);
    await db.exec("update sessions set status = 'scheduled', scheduled_at = now() + interval '1 day' where id = 1");
    await assert.rejects(complete(), /meeting_not_started/);
    await reschedule();
    await db.exec("update sessions set scheduled_at = now() - interval '1 hour' where id = 1");
    await complete();
    await assert.rejects(reschedule(), /meeting_already_reflected/);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [mentor]);
    await complete();
    const result = await db.query('select status, reflection as mentee_reflection, mentor_reflection from sessions where id = 1');
    assert.equal(result.rows[0].status, 'completed');
    assert.equal(result.rows[0].mentee_reflection, 'I learned something');
  } finally {
    await db.close();
  }
});
