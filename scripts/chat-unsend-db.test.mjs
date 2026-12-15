import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261210220000_unsend_chat_messages.sql', import.meta.url), 'utf8');

test('chat edits and deletions respect ownership, membership and revision order', async () => {
  const db = new PGlite();
  const sender = randomUUID(), peer = randomUUID(), outsider = randomUUID();
  const identify = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  const edit = async (collection, id, body, revision = 0) => (await db.query(
    'select edit_chat_message($1, 1, $2, $3, $4) result', [collection, id, revision, body]
  )).rows[0].result;
  const data = async (rpc, args) => (await db.query(`select ${rpc}($1, $2) result`, args)).rows[0].result;
  try {
    await db.exec(`
      create schema auth; create role anon; create role authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table profiles(id uuid primary key, name text, active boolean default true);
      create function public.is_active_user() returns boolean language sql stable as $$ select coalesce((select active from public.profiles where id=auth.uid()), false) $$;
      create table sessions(id bigint primary key, mentor_id uuid, mentee_id uuid);
      create table group_members(group_id bigint, user_id uuid);
      create table session_messages(id bigint primary key, session_id bigint, sender_id uuid, kind text, body text not null check (char_length(trim(body)) > 0), created_at timestamptz default now(), client_id uuid);
      create table group_messages(id bigint primary key, group_id bigint, sender_id uuid, body text not null check (char_length(body) > 0), created_at timestamptz default now(), client_id uuid);
      create table notification_outbox(topic text, status text, payload jsonb, claimed_at timestamptz, last_error text);
      insert into profiles(id,name) values ('${sender}','Sender'), ('${peer}','Peer'), ('${outsider}','Outsider');
      insert into sessions values (1,'${sender}','${peer}'), (2,'${sender}','${peer}');
      insert into group_members values (1,'${sender}'),(1,'${peer}');
      insert into session_messages(id,session_id,sender_id,kind,body) values (1,1,'${sender}','message','direct to redact'), (2,1,'${sender}','request','keep this request'), (3,2,'${sender}','message','newer session');
      insert into group_messages(id,group_id,sender_id,body) values (1,1,'${sender}','group to redact');
      insert into notification_outbox(topic,status,payload) values ('session_message_received','queued','{"session_id":1,"message_id":1}'), ('session_message_received','queued','{"session_id":2,"message_id":3}'), ('session_message_received','sent','{"session_id":1,"message_id":1}');
    `);
    await db.exec(migration);
    await db.exec(`
      create table session_reads(session_id bigint, user_id uuid, last_read_at timestamptz);
      create table group_reads(group_id bigint, user_id uuid, last_read_at timestamptz);
      create table organizations(id uuid primary key, type text);
      create table groups(id bigint primary key, organization_id uuid);
      alter table profiles add column organization_id uuid default '${sender}', add column deactivated_at timestamptz;
      alter table group_members add column role text default 'member';
      insert into organizations values ('${sender}','inter');
      insert into groups values (1,'${sender}');
      create function redacted_name(text) returns text language sql as $$ select 'Masked'::text $$;
    `);
    await db.exec(await readFile(new URL('../supabase/migrations/20261213120000_chat_read_and_roster.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261216120000_edit_chat_messages.sql', import.meta.url), 'utf8'));
    await db.exec('set role anon');
    await assert.rejects(edit('sessions', 1, 'no'), /permission denied/);
    await assert.rejects(data('unsend_session_message',[1,1]), /permission denied/);
    await db.exec('set role authenticated');
    await identify(peer);
    await assert.rejects(data('unsend_session_message',[1,1]), /not_found/);
    await assert.rejects(data('unsend_group_message',[1,1]), /not_found/);
    for (const collection of ['sessions', 'groups']) {
      await assert.rejects(edit(collection, 1, 'peer'), /message_unavailable/);
    }
    const roster = async () => (await db.query('select chat_group_roster(1) as members')).rows[0].members;
    assert.equal((await roster()).find(m => m.user_id === sender).name, 'Masked');
    await identify(outsider);
    await assert.rejects(roster(), /not_allowed/);
    await assert.rejects(data('unsend_session_message',[1,1]), /not_found/);
    await assert.rejects(data('unsend_group_message',[1,1]), /not_found/);
    await identify(sender);
    await assert.rejects(data('unsend_session_message',[1,2]), /not_found/);
    await assert.rejects(data('unsend_session_message',[2,1]), /not_found/);
    await assert.rejects(edit('sessions', 2, 'request'), /message_unavailable/);
    await assert.rejects(edit('sessions', 3, 'wrong thread'), /message_unavailable/);
    for (const collection of ['sessions', 'groups']) {
      await assert.rejects(edit(collection, 1, '  '), /invalid_message/);
      await assert.rejects(edit(collection, 1, 'x'.repeat(6001)), /invalid_message/);
      const updated = await edit(collection, 1, '  correction  ');
      assert.equal(updated.body, 'correction');
      assert.equal(updated.revision, 1);
      await assert.rejects(edit(collection, 1, 'stale'), /message_unavailable/);
    }
    await identify(peer);
    for (const page of [await data('my_session_messages',[2,null]), await data('my_group_messages',[1,50])]) {
      assert.equal(page.messages[0].body, 'correction');
      assert.equal(page.messages[0].revision, 1);
    }
    await identify(sender);
    const first = await data('unsend_session_message',[1,1]);
    assert.equal(first.body, 'Message deleted.');
    assert.ok(first.unsent_at);
    assert.deepEqual(await data('unsend_session_message',[1,1]), first);
    assert.equal((await data('unsend_group_message',[1,1])).body, 'Message deleted.');
    for (const collection of ['sessions', 'groups']) {
      await assert.rejects(edit(collection, 1, 'resurrect', 1), /message_unavailable/);
    }
    await assert.rejects(db.exec("update session_messages set body='resume' where id=1"), /permission denied/);
    await identify(peer);
    const counts = (await db.query('select my_unread_message_counts() as counts')).rows[0].counts;
    assert.deepEqual(counts.session_unread, { 1: 1, 2: 1 });
    assert.equal(counts.groups, 0);
    const direct = await data('my_session_messages',[2,null]);
    assert.equal(direct.messages[0].body,'Message deleted.');
    assert.equal(direct.messages[1].body,'keep this request');
    assert.equal(direct.messages[2].body,'newer session');
    const group = await data('my_group_messages',[1,50]);
    assert.equal(group.messages[0].body,'Message deleted.');
    await db.exec('reset role');
    const outbox = (await db.query('select status,last_error from notification_outbox order by status')).rows;
    assert.deepEqual(outbox,[{status:'failed',last_error:'message_unsent'},{status:'queued',last_error:null},{status:'sent',last_error:null}]);
    await db.query('delete from group_members where user_id=$1',[sender]);
    await db.exec('set role authenticated');
    await identify(sender);
    await assert.rejects(data('unsend_group_message',[1,1]), /not_found/);
    await assert.rejects(edit('groups', 1, 'former member'), /not_found/);
  } finally { await db.close(); }
});
