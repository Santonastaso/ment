import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261206102000_bound_discovery_candidates.sql', import.meta.url), 'utf8');
const organization = '10000000-0000-0000-0000-000000000001';
const viewer = '10000000-0000-0000-0000-000000000002';

test('discovery reaches a relevant member beyond the pilot pool with a bounded prompt window', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table profiles(id uuid primary key, name text, job_title text, department text, program text,
        cohort_year integer, location text, seniority text, tenure_years integer, bio text,
        linkedin_headline text, organization_id uuid, admin_scope text default 'none',
        onboarding_complete boolean default true, deactivated_at timestamptz, ai_opt_out boolean default false);
      create table skills(user_id uuid, skill text, type text);
      create table career_history(id bigserial primary key, user_id uuid, role_title text,
        company text, description text, start_year integer, end_year integer);
      create table sessions(mentor_id uuid, mentee_id uuid, status text, request_expires_at timestamptz);
      create function is_currently_available_mentor(uuid) returns boolean language sql stable as $$ select true $$;
      create function discovery_candidates(uuid,uuid,text,uuid default null) returns jsonb language sql as $$ select '[]'::jsonb $$;
    `);
    await db.exec(migration);
    await db.query(`insert into profiles(id,name,job_title,organization_id)
      select md5('candidate-' || n)::uuid, 'Candidate ' || lpad(n::text, 4, '0'),
        case when n = 620 then 'Accounting mentor' else 'General member' end, $1
      from generate_series(1, 2000) n`, [organization]);
    const target = (await db.query("select md5('candidate-620')::uuid id")).rows[0].id;
    const result = await db.query('select discovery_candidates($1,$2,$3) value', [organization, viewer, 'accounting']);
    const first = result.rows[0].value;
    assert.equal(first.length, 32);
    assert.equal(first[0].id, target, 'all 2000 eligible rows are ranked before the 32-person window');
    const excluded = first.map(person => person.id);
    const next = (await db.query('select discovery_candidates($1,$2,$3,$4,$5::uuid[]) value',
      [organization, viewer, 'accounting', null, excluded])).rows[0].value;
    assert.equal(next.length, 32);
    assert.ok(next.every(person => !excluded.includes(person.id)), 'more options reach a new window');
    assert.equal((await db.query("select has_function_privilege('authenticated','discovery_candidates(uuid,uuid,text,uuid,uuid[])','EXECUTE') value")).rows[0].value, false);
  } finally { await db.close(); }
});
