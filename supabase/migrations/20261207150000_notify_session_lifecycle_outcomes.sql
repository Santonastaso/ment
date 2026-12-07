-- The conversation timeline records these changes, but the other member
-- also needs to know when a request ends or a meeting time changes.
create or replace function public.enqueue_session_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  recipient uuid;
  event_topic text;
  event_payload jsonb;
  event_key text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.notification_outbox (user_id, channel, topic, payload, idempotency_key)
      values (new.mentor_id, 'email', 'session_request_received',
        jsonb_build_object('session_id', new.id), 'session:' || new.id || ':requested')
      on conflict (idempotency_key) do nothing;
    end if;
    return new;
  end if;

  if old.status = 'pending' and new.status = 'scheduled' then
    insert into public.notification_outbox (user_id, channel, topic, payload, idempotency_key)
    values (new.mentee_id, 'email', 'session_request_accepted',
      jsonb_build_object('session_id', new.id), 'session:' || new.id || ':accepted')
    on conflict (idempotency_key) do nothing;
    return new;
  end if;

  if actor = new.mentor_id then recipient := new.mentee_id;
  elsif actor = new.mentee_id then recipient := new.mentor_id;
  else return new; end if;

  if old.status = 'scheduled' and new.status = 'cancelled' then
    event_topic := 'session_meeting_cancelled';
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor,
      'scheduled_at', old.scheduled_at);
  elsif old.status = 'pending' and new.status = 'declined' and actor = new.mentor_id then
    event_topic := 'session_request_declined';
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor);
  elsif old.status = 'pending' and new.status = 'cancelled' and actor = new.mentee_id
      and new.expired_at is null then
    event_topic := 'session_request_withdrawn';
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor);
  elsif old.status = 'scheduled' and new.status = 'scheduled'
      and new.scheduled_at is distinct from old.scheduled_at
      and new.scheduled_at is not null then
    event_topic := case when old.scheduled_at is null
      then 'session_meeting_time_confirmed' else 'session_meeting_rescheduled' end;
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor,
      'scheduled_at', new.scheduled_at);
  else
    return new;
  end if;

  if not exists (select 1 from public.profiles p
      where p.id = recipient and p.deactivated_at is null) then return new; end if;
  event_key := 'session:' || new.id || ':' || event_topic;
  if event_topic in ('session_meeting_time_confirmed', 'session_meeting_rescheduled') then
    event_key := event_key || ':' || gen_random_uuid();
  end if;
  insert into public.notification_outbox (user_id, channel, topic, payload, idempotency_key)
  values (recipient, 'email', event_topic, event_payload, event_key)
  on conflict (idempotency_key) do nothing;
  return new;
end;
$$;

revoke all on function public.enqueue_session_notification() from public, anon, authenticated;
drop trigger if exists enqueue_session_notification on public.sessions;
create trigger enqueue_session_notification
after insert or update of status, scheduled_at on public.sessions
for each row execute function public.enqueue_session_notification();
