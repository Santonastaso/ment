import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261207130000_coalesce_unread_message_notifications.sql', import.meta.url), 'utf8');
const sender = '10000000-0000-0000-0000-000000000001';
const recipient = '10000000-0000-0000-0000-000000000002';

test('one pending email per unread conversation survives a burst and old reminders retire', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table profiles(id uuid primary key, deactivated_at timestamptz);
      create table sessions(id bigint primary key, mentor_id uuid, mentee_id uuid);
      create table session_messages(id bigserial primary key, session_id bigint, sender_id uuid,
        kind text not null, body text, created_at timestamptz not null default now());
      create table notification_outbox(id bigserial primary key, user_id uuid, channel text, topic text,
        payload jsonb, idempotency_key text unique, next_attempt_at timestamptz default now(),
        status text not null default 'queued', claimed_at timestamptz, last_error text);
      insert into profiles(id) values ('${sender}'), ('${recipient}');
      insert into sessions values (7,'${sender}','${recipient}'), (8,'${sender}','${recipient}');
      insert into notification_outbox(user_id,topic,payload,idempotency_key) values
        ('${recipient}','session_message_unread_reminder_24h','{"session_id":7,"message_id":10}','old:10'),
        ('${recipient}','session_message_unread_reminder_24h','{"session_id":7,"message_id":11}','old:11'),
        ('${recipient}','session_message_unread_reminder_24h','{"session_id":8,"message_id":12}','other:12');
      insert into notification_outbox(user_id,topic,payload,idempotency_key,status) values
        ('${recipient}','session_message_received','{"session_id":7,"message_id":9}','sent:9','sent');
      create function enqueue_session_message_notification() returns trigger language plpgsql as
        $$ begin return new; end $$;
      create trigger enqueue_session_message_notification after insert on session_messages
        for each row execute function enqueue_session_message_notification();
    `);
    await db.exec(migration);
    const retired = (await db.query("select idempotency_key,status,last_error from notification_outbox order by id")).rows;
    assert.deepEqual(retired.map(row => row.status), ['failed', 'queued', 'queued', 'sent']);
    assert.equal(retired[0].last_error, 'superseded_by_newer_message');

    for (let i = 0; i < 3; i++) {
      await db.query('insert into session_messages(session_id,sender_id,kind,body) values (7,$1,\'message\',$2)',
        [sender, `Private message ${i + 1}`]);
    }
    const queued = (await db.query(`select topic,payload from notification_outbox
      where status='queued' and payload->>'session_id'='7' order by topic`)).rows;
    assert.deepEqual(queued.map(row => row.topic), [
      'session_message_received', 'session_message_unread_reminder_24h',
      'session_message_unread_reminder_48h',
    ]);
    assert.ok(queued.every(row => row.payload.message_id === 3));
    assert.ok(queued.every(row => !JSON.stringify(row.payload).includes('Private message')));
    assert.equal((await db.query("select status from notification_outbox where idempotency_key='other:12'")).rows[0].status, 'queued');
    assert.equal((await db.query("select status from notification_outbox where idempotency_key='sent:9'")).rows[0].status, 'sent');
  } finally { await db.close(); }
});
