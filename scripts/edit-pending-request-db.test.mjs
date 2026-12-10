import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261209102718_edit_pending_session_request.sql', import.meta.url), 'utf8');
const requester = '10000000-0000-0000-0000-000000000001';
const mentor = '10000000-0000-0000-0000-000000000002';

test('pending request edits belong to the requester and stop after a reply or expiry', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.sessions (
        id bigint primary key, mentor_id uuid not null, mentee_id uuid not null,
        title text not null, pre_session_question text not null, status text not null,
        created_at timestamptz not null default now(), request_expires_at timestamptz,
        last_activity_at timestamptz
      );
      create table public.session_messages (
        session_id bigint, sender_id uuid, kind text, body text
      );
      create function public.session_payload(p_session public.sessions, p_viewer uuid)
      returns jsonb language sql as $$ select to_jsonb(p_session) $$;
    `);
    await db.exec(migration);
    await db.query('insert into sessions(id, mentor_id, mentee_id, title, pre_session_question, status) values (1, $1, $2, $3, $4, $5)',
      [mentor, requester, 'Original', 'Original focus', 'pending']);
    const edit = (title, question) => db.query('select public.edit_pending_session_request(1, $1, $2) as result', [title, question]);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [mentor]);
    await assert.rejects(edit('Changed', 'New focus'), /forbidden/);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [requester]);
    await assert.rejects(edit(' ', 'New focus'), /invalid_title/);
    const result = await edit('Changed', 'New focus');
    assert.equal(result.rows[0].result.title, 'Changed');
    assert.equal(result.rows[0].result.pre_session_question, 'New focus');
    assert.equal((await db.query('select count(*)::int as count from session_messages')).rows[0].count, 1);
    await db.exec("update sessions set status = 'scheduled' where id = 1");
    await assert.rejects(edit('Later', 'Later focus'), /request_not_editable/);
    await db.exec("update sessions set status = 'pending', request_expires_at = now() - interval '1 second' where id = 1");
    await assert.rejects(edit('Later', 'Later focus'), /request_not_editable/);
  } finally {
    await db.close();
  }
});
