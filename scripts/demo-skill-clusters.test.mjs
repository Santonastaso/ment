import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const seed = await readFile(new URL('demo/seed-skill-clusters.sql', import.meta.url), 'utf8');
const remove = await readFile(new URL('demo/remove-skill-clusters.sql', import.meta.url), 'utf8');

test('synthetic skill clusters release only five-person edges and remove cleanly', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create table auth.users(id uuid primary key, email text);
      create table organizations(id uuid primary key, slug text);
      create table profiles(id uuid primary key, organization_id uuid, admin_scope text default 'none',
        deactivated_at timestamptz, onboarding_complete boolean default true);
      create table skills(id bigserial primary key, user_id uuid, skill text, type text, example_project text default '');
      insert into organizations values ('10000000-0000-0000-0000-000000000001','ment-demo');
      insert into auth.users select md5('demo-'||n)::uuid,
        case when n = 16 then 'real@example.com' else 'demo-'||n||'@ment.invalid' end
        from generate_series(1,16) n;
      insert into profiles(id,organization_id) select id,
        '10000000-0000-0000-0000-000000000001' from auth.users;
      insert into skills(user_id,skill,type,example_project)
        select id, 'Existing expertise', 'can_teach', '' from auth.users where email='demo-1@ment.invalid';
    `);
    await db.exec(seed);
    const links = (await db.query(`select a.skill left_skill,b.skill right_skill,count(distinct a.user_id)::int people
      from skills a join skills b on a.user_id=b.user_id and a.skill<b.skill
      where a.example_project='[Sprint 9 synthetic graph]' and b.example_project='[Sprint 9 synthetic graph]'
      group by a.skill,b.skill order by a.skill,b.skill`)).rows;
    assert.deepEqual(links.map(row => row.people), [5, 5, 5]);
    assert.equal((await db.query("select count(*)::int n from skills where example_project='[Sprint 9 synthetic graph]' ")).rows[0].n, 30);
    assert.equal((await db.query("select count(*)::int n from skills s join auth.users u on u.id=s.user_id where u.email='real@example.com'")).rows[0].n, 0);
    await db.exec(seed);
    assert.equal((await db.query("select count(*)::int n from skills where example_project='[Sprint 9 synthetic graph]' ")).rows[0].n, 30);
    await db.exec(remove);
    assert.deepEqual((await db.query('select skill from skills')).rows.map(row => row.skill), ['Existing expertise']);
  } finally { await db.close(); }
});
