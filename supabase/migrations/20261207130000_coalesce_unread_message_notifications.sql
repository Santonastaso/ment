-- A conversation can receive several messages between five-minute worker
-- runs. Keep one pending email per conversation and notification stage.
create or replace function public.enqueue_session_message_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare recipient uuid;
begin
  if new.kind <> 'message' then return new; end if;

  select case
    when new.sender_id = s.mentor_id then s.mentee_id
    when new.sender_id = s.mentee_id then s.mentor_id
    else null
  end into recipient
  from public.sessions s where s.id = new.session_id;

  if recipient is null or not exists (
    select 1 from public.profiles p where p.id = recipient and p.deactivated_at is null
  ) then return new; end if;

  perform pg_advisory_xact_lock(hashtext(recipient::text || ':' || new.session_id::text));
  update public.notification_outbox
  set status = 'failed', claimed_at = null, last_error = 'superseded_by_newer_message'
  where user_id = recipient and status = 'queued'
    and topic in ('session_message_received', 'session_message_unread_reminder_24h',
                  'session_message_unread_reminder_48h')
    and payload->>'session_id' = new.session_id::text;

  insert into public.notification_outbox(
    user_id, channel, topic, payload, idempotency_key, next_attempt_at
  ) values
    (recipient, 'email', 'session_message_received',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id, now()),
    (recipient, 'email', 'session_message_unread_reminder_24h',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id || ':unread-reminder:24h', new.created_at + interval '24 hours'),
    (recipient, 'email', 'session_message_unread_reminder_48h',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id || ':unread-reminder:48h', new.created_at + interval '48 hours')
  on conflict (idempotency_key) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_session_message_notification() from public, anon, authenticated;

-- Retire existing duplicate reminders, including those queued before this
-- migration. Sent mail remains an audit record and is never changed.
with ranked as (
  select id, row_number() over (
    partition by user_id, topic, payload->>'session_id'
    order by (payload->>'message_id')::bigint desc, id desc
  ) as position
  from public.notification_outbox
  where status = 'queued'
    and topic in ('session_message_received', 'session_message_unread_reminder_24h',
                  'session_message_unread_reminder_48h')
    and payload->>'message_id' ~ '^[0-9]+$'
)
update public.notification_outbox n
set status = 'failed', claimed_at = null, last_error = 'superseded_by_newer_message'
from ranked r where n.id = r.id and r.position > 1;
