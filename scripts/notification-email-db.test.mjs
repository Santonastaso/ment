import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261206100000_verify_notification_email.sql', import.meta.url), 'utf8');
const user = '10000000-0000-0000-0000-000000000001';
const other = '10000000-0000-0000-0000-000000000002';
const token = 'a'.repeat(64);

test('only the signed-in owner can activate a pending notification address', async () => {
  const db = new PGlite();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = id => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema extensions;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      -- PGlite has no pgcrypto extension. This deterministic stand-in exercises
      -- the migration's owner, expiry and comparison logic.
      create function extensions.digest(text,text) returns bytea language sql immutable as
        $$ select decode(md5($1),'hex') $$;
      create table profiles(id uuid primary key, notification_email text, deactivated_at timestamptz);
      grant update (notification_email) on profiles to authenticated;
      insert into profiles(id) values ('${user}'), ('${other}');
    `);
    await db.exec(migration.split('select cron.schedule(')[0]);
    await db.query(`insert into notification_email_verifications(user_id,email,token_hash,expires_at)
      values ($1,'verified@example.org',encode(extensions.digest($2,'sha256'),'hex'),now()+interval '30 minutes')`, [user, token]);
    await as(other);
    assert.equal((await one('select confirm_notification_email($1) value', [token])).value, false);
    await as(user);
    assert.equal((await one('select confirm_notification_email($1) value', ['b'.repeat(64)])).value, false);
    assert.equal((await one('select notification_email from profiles where id=$1', [user])).notification_email, null);
    assert.equal((await one('select confirm_notification_email($1) value', [token])).value, true);
    assert.equal((await one('select notification_email from profiles where id=$1', [user])).notification_email, 'verified@example.org');
    assert.equal((await one('select confirm_notification_email($1) value', [token])).value, false, 'link is one-use');
    await db.query(`insert into notification_email_verifications(user_id,email,token_hash,expires_at)
      values ($1,'expired@example.org',encode(extensions.digest($2,'sha256'),'hex'),now()-interval '1 minute')`, [user, token]);
    assert.equal((await one('select confirm_notification_email($1) value', [token])).value, false, 'expired link cannot replace verified address');
    assert.equal((await one('select clear_notification_email() value')).value, true);
    assert.equal((await one('select notification_email from profiles where id=$1', [user])).notification_email, null);
    assert.equal((await one("select has_column_privilege('authenticated','profiles','notification_email','UPDATE') value")).value, false);
  } finally { await db.close(); }
});
