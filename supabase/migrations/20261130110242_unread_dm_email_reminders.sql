-- Add forward-looking reminders for direct messages that are still unread.
-- There is deliberately no backfill: only messages created after this
-- migration receives reminders.
create or replace function public.enqueue_session_message_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recipient uuid;
begin
  if new.kind <> 'message' then return new; end if;

  select case
    when new.sender_id = s.mentor_id then s.mentee_id
    when new.sender_id = s.mentee_id then s.mentor_id
    else null
  end
  into recipient
  from public.sessions s
  where s.id = new.session_id;

  if recipient is null or not exists (
    select 1 from public.profiles p
    where p.id = recipient and p.deactivated_at is null
  ) then return new; end if;

  -- The immediate notification and each reminder use their own idempotency
  -- key. The worker checks session_reads immediately before delivery, so a
  -- member who opens the conversation receives neither reminder.
  insert into public.notification_outbox(
    user_id, channel, topic, payload, idempotency_key, next_attempt_at
  )
  values
    (recipient, 'email', 'session_message_received',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id, now()),
    (recipient, 'email', 'session_message_unread_reminder_24h',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id || ':unread-reminder:24h',
      new.created_at + interval '24 hours'),
    (recipient, 'email', 'session_message_unread_reminder_48h',
      jsonb_build_object('session_id', new.session_id, 'message_id', new.id),
      'session-message:' || new.id || ':unread-reminder:48h',
      new.created_at + interval '48 hours')
  on conflict (idempotency_key) do nothing;

  return new;
end;
$$;

revoke all on function public.enqueue_session_message_notification() from public, anon, authenticated;
