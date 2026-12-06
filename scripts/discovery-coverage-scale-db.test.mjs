import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261206103000_query_aware_discovery_coverage.sql', import.meta.url), 'utf8');

test('rare requested vocabulary survives the bounded coverage window', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table profiles(id uuid primary key, organization_id uuid, department text, program text,
        job_title text, location text, admin_scope text default 'none', onboarding_complete boolean default true,
        deactivated_at timestamptz, ai_opt_out boolean default false);
      create table skills(user_id uuid, skill text, type text);
    `);
    await db.exec(migration);
    const org = '10000000-0000-0000-0000-000000000001';
    const viewer = '10000000-0000-0000-0000-000000000002';
    await db.query(`insert into profiles(id,organization_id,job_title)
      select md5('member-' || n)::uuid, $1,
        case when n = 301 then 'Zoological field researcher' else 'Analyst ' || lpad(n::text, 3, '0') end
      from generate_series(1,301) n`, [org]);
    await db.query(`insert into skills(user_id,skill,type)
      select md5('member-' || n)::uuid,
        case when n = 301 then 'Zoological conservation' else 'Analytics ' || lpad(n::text, 3, '0') end,
        'can_teach' from generate_series(1,301) n`);
    const coverage = (await db.query('select discovery_network_coverage_for_query($1,$2,$3) value',
      [org, viewer, 'Zoological conservation mentor'])).rows[0].value;
    assert.equal(coverage.member_count, 301);
    assert.equal(coverage.skills.length, 250);
    assert.equal(coverage.skills[0], 'Zoological conservation');
    assert.equal(coverage.job_titles.length, 120);
    assert.equal((await db.query("select has_function_privilege('authenticated','discovery_network_coverage_for_query(uuid,uuid,text)','EXECUTE') value")).rows[0].value, false);
  } finally { await db.close(); }
});
