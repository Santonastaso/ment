import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261207100000_member_read_budget.sql', import.meta.url), 'utf8');
const unavailableMigration = await readFile(new URL('../supabase/migrations/20261208210837_peer_profile_unavailable.sql', import.meta.url), 'utf8');
const viewer = '10000000-0000-0000-0000-000000000001';
const peer = '10000000-0000-0000-0000-000000000002';

test('directory pages and unrelated profile reads share a bounded daily disclosure budget', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table directory_access_events(user_id uuid, requested_at timestamptz not null default now());
      create table sessions(mentor_id uuid, mentee_id uuid);
      create table group_members(group_id bigint, user_id uuid);
      create function is_active_user() returns boolean language sql stable as $$ select auth.uid() is not null $$;
      create function check_directory_access_limit() returns boolean language plpgsql volatile as $$
        begin insert into directory_access_events(user_id) values (auth.uid()); return true; end;
      $$;
      create function directory_browse_unthrottled(
        p_limit integer default 12, p_offset integer default 0, p_persona text default null,
        p_program text default null, p_cohort_year integer default null, p_location text default null,
        p_working_language text default null, p_query text default null, p_sort text default 'relevance'
      ) returns jsonb language sql as $$ select jsonb_build_object('limit', p_limit) $$;
      create function directory_browse(
        p_limit integer default 12, p_offset integer default 0, p_persona text default null,
        p_program text default null, p_cohort_year integer default null, p_location text default null,
        p_working_language text default null, p_query text default null, p_sort text default 'relevance'
      ) returns jsonb language sql as $$ select '{}'::jsonb $$;
      create function peer_profile(p_user_id uuid) returns jsonb language plpgsql as $$
        begin
          if p_user_id = '10000000-0000-0000-0000-000000000003' then raise exception 'not_found'; end if;
          return jsonb_build_object('id', p_user_id);
        end;
      $$;
      create function peer_linkedin(p_user_id uuid) returns jsonb language sql as
        $$ select jsonb_build_object('linkedin_url', 'https://linkedin.com/in/example') $$;
    `);
    await db.exec(migration);
    await db.exec(unavailableMigration);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [viewer]);
    for (let i = 0; i < 5; i++) {
      assert.equal((await db.query('select directory_browse(100) value')).rows[0].value.limit, 100);
    }
    const discovered = (await db.query('select peer_profile($1) value', [peer])).rows[0].value;
    assert.equal(discovered.id, peer, 'discovery still opens a full profile for a new person');
    assert.equal(discovered.linkedin_url, 'https://linkedin.com/in/example', 'LinkedIn remains on the guarded profile response');
    assert.equal((await db.query('select directory_browse(99) value')).rows[0].value.limit, 99);
    assert.equal((await db.query('select directory_browse(100) value')).rows[0].value.error, 'rate_limited');
    assert.equal((await db.query('select peer_profile($1) value', [peer])).rows[0].value.error, 'rate_limited');
    assert.equal((await db.query('select count(*)::int count from directory_access_events where requested_rows > 0')).rows[0].count, 9);
    await db.query('insert into sessions(mentor_id, mentee_id) values ($1,$2)', [viewer, peer]);
    assert.equal((await db.query('select peer_profile($1) value', [peer])).rows[0].value.id, peer,
      'an existing conversation can still resolve its participant');
    assert.equal((await db.query("select has_function_privilege('authenticated','peer_profile_unthrottled(uuid)','EXECUTE') value")).rows[0].value, false);
    assert.equal((await db.query("select has_function_privilege('authenticated','consume_member_read_budget(integer)','EXECUTE') value")).rows[0].value, false);
    assert.equal((await db.query("select has_function_privilege('authenticated','peer_linkedin(uuid)','EXECUTE') value")).rows[0].value, false);
    await db.exec('delete from directory_access_events');
    const unavailablePeer = '10000000-0000-0000-0000-000000000003';
    assert.equal((await db.query('select peer_profile($1) value', [unavailablePeer])).rows[0].value, null);
    assert.equal((await db.query('select sum(requested_rows)::int used from directory_access_events')).rows[0].used, 1);
  } finally { await db.close(); }
});
