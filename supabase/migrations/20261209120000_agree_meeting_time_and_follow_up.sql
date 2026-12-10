-- A proposed time is visible to both people but never replaces the confirmed
-- meeting or calendar event until the other participant accepts it.
alter table public.sessions
  add column if not exists proposed_time_at timestamptz,
  add column if not exists proposed_time_by uuid references auth.users(id);

create or replace function public.session_payload(p_session public.sessions, p_viewer uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p_session.id, 'route_token', p_session.route_token, 'mentor_id', p_session.mentor_id, 'mentee_id', p_session.mentee_id,
    'connection_id', p_session.connection_id, 'title', p_session.title,
    'scheduled_at', p_session.scheduled_at, 'duration_minutes', p_session.duration_minutes,
    'proposed_time_at', p_session.proposed_time_at, 'proposed_time_by', p_session.proposed_time_by,
    'status', p_session.status, 'pre_session_question', p_session.pre_session_question,
    'outbound_message', p_session.outbound_message, 'meeting_url', p_session.meeting_url,
    'follow_up_intent', p_session.follow_up_intent, 'accepted_at', p_session.accepted_at,
    'occurred_at', p_session.occurred_at, 'last_activity_at', p_session.last_activity_at,
    'reflection', case when p_session.mentee_id = p_viewer then p_session.reflection else '' end,
    'mentor_reflection', case when p_session.mentor_id = p_viewer then p_session.mentor_reflection else '' end,
    'mentee_rating', case when p_session.mentee_id = p_viewer then p_session.mentee_rating else null end,
    'mentor_rating', case when p_session.mentor_id = p_viewer then p_session.mentor_rating else null end,
    'mentee_completed_at', p_session.mentee_completed_at,
    'mentor_completed_at', p_session.mentor_completed_at,
    'mentee_acknowledged_at', p_session.mentee_acknowledged_at,
    'topics', p_session.topics, 'created_at', p_session.created_at
  );
$$;

-- request_conversation reaches this function before the insert trigger. Keep
-- the pair's active-session rule in pm_session_guard alone, so a saved
-- reflection cannot be rejected by an older duplicate check here.
create or replace function public.request_session(
  p_mentor_id uuid, p_title text, p_scheduled_at timestamptz default null,
  p_duration_minutes int default 60, p_pre_session_question text default null,
  p_topics jsonb default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); caller_org uuid; mentor public.profiles;
  topics jsonb; result public.sessions;
begin
  if caller is null then raise exception 'auth_required'; end if;
  if p_mentor_id is null or p_mentor_id = caller then raise exception 'mentor_required'; end if;
  if p_title is null or length(trim(p_title)) = 0 then raise exception 'title_required'; end if;
  if length(coalesce(p_pre_session_question, '')) > 6000 then raise exception 'question_too_long'; end if;
  select organization_id into caller_org from public.profiles where id = caller;
  select * into mentor from public.profiles where id = p_mentor_id;
  if mentor.id is null or mentor.deactivated_at is not null
    or mentor.organization_id is distinct from caller_org then raise exception 'mentor_not_available'; end if;
  if not public.is_currently_available_mentor(p_mentor_id) then raise exception 'mentor_paused'; end if;
  topics := coalesce(p_topics, '[]'::jsonb);
  if jsonb_typeof(topics) <> 'array' then topics := '[]'::jsonb; end if;
  insert into public.sessions(mentor_id, mentee_id, title, scheduled_at, duration_minutes, pre_session_question, topics, status)
  values(p_mentor_id, caller, trim(p_title), p_scheduled_at,
    least(greatest(coalesce(p_duration_minutes, 60), 15), 240), coalesce(p_pre_session_question, ''), topics, 'pending')
  returning * into result;
  return public.session_payload(result, caller);
end;
$$;

create or replace function public.reschedule_session(p_session_id bigint, p_scheduled_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions;
begin
  if p_scheduled_at is null or p_scheduled_at <= now() then raise exception 'invalid_schedule'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) or row.status <> 'scheduled' then raise exception 'forbidden'; end if;
  if row.mentor_completed_at is not null or row.mentee_completed_at is not null
    or (row.scheduled_at is not null and row.scheduled_at <= now()) then
    raise exception 'meeting_already_started';
  end if;
  if row.scheduled_at = p_scheduled_at then raise exception 'time_unchanged'; end if;
  update public.sessions set proposed_time_at = p_scheduled_at, proposed_time_by = caller,
    last_activity_at = now() where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'system', 'Meeting time proposed.');
  return public.session_payload(row, caller);
end;
$$;

create or replace function public.enqueue_session_time_proposal_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); recipient uuid; event_topic text; event_payload jsonb;
begin
  if new.status <> 'scheduled' or new.scheduled_at is distinct from old.scheduled_at then return new; end if;
  if new.proposed_time_at is not null and new.proposed_time_at is distinct from old.proposed_time_at then
    actor := new.proposed_time_by;
    event_topic := 'session_meeting_time_proposed';
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor,
      'proposed_time_at', new.proposed_time_at);
  elsif old.proposed_time_at is not null and new.proposed_time_at is null then
    event_topic := 'session_meeting_time_declined';
    event_payload := jsonb_build_object('session_id', new.id, 'actor_id', actor);
  else
    return new;
  end if;
  if actor not in (new.mentor_id, new.mentee_id) then return new; end if;
  recipient := case when actor = new.mentor_id then new.mentee_id else new.mentor_id end;
  if not exists (select 1 from public.profiles p where p.id = recipient and p.deactivated_at is null) then return new; end if;
  insert into public.notification_outbox (user_id, channel, topic, payload, idempotency_key)
  values (recipient, 'email', event_topic, event_payload,
    'session:' || new.id || ':' || event_topic || ':' || gen_random_uuid())
  on conflict (idempotency_key) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_session_time_proposal_notification() from public, anon, authenticated;
drop trigger if exists enqueue_session_time_proposal_notification on public.sessions;
create trigger enqueue_session_time_proposal_notification
after update of proposed_time_at on public.sessions
for each row execute function public.enqueue_session_time_proposal_notification();
revoke all on function public.reschedule_session(bigint, timestamptz) from public, anon;
grant execute on function public.reschedule_session(bigint, timestamptz) to authenticated;

create or replace function public.respond_session_time(p_session_id bigint, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions;
begin
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) or row.status <> 'scheduled'
    or row.proposed_time_at is null or row.proposed_time_by = caller then raise exception 'forbidden'; end if;
  if p_accept is null then raise exception 'decision_required'; end if;
  if row.mentor_completed_at is not null or row.mentee_completed_at is not null
    or (row.scheduled_at is not null and row.scheduled_at <= now()) then
    raise exception 'meeting_already_started';
  end if;
  if p_accept and row.proposed_time_at <= now() then raise exception 'proposed_time_expired'; end if;
  update public.sessions set
    scheduled_at = case when p_accept then proposed_time_at else scheduled_at end,
    proposed_time_at = null, proposed_time_by = null, last_activity_at = now()
  where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'system', case when p_accept then 'Meeting time confirmed.' else 'Meeting time declined.' end);
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.respond_session_time(bigint, boolean) from public, anon;
grant execute on function public.respond_session_time(bigint, boolean) to authenticated;

-- A completed reflection releases only its author to request a follow-up.
-- Keep pending requests and meetings without the requester's reflection blocking.
create or replace function public.pm_session_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare recipient public.profiles; sender public.profiles; settings public.organizations;
begin
  if TG_OP = 'INSERT' then
    select * into recipient from public.profiles where id = new.mentor_id for update;
    select * into sender from public.profiles where id = new.mentee_id;
    if recipient.id is null or sender.id is null or recipient.id = sender.id
      or recipient.organization_id is distinct from sender.organization_id
      or recipient.admin_scope <> 'none' or sender.admin_scope <> 'none'
      or recipient.deactivated_at is not null or sender.deactivated_at is not null then
      raise exception 'recipient_not_available';
    end if;
    if not public.is_currently_available_mentor(recipient.id) then raise exception 'mentor_paused'; end if;
    select * into settings from public.organizations where id = recipient.organization_id;
    if exists(select 1 from public.sessions s where s.status in ('pending','scheduled') and public.is_active_connection(s)
      and least(s.mentor_id,s.mentee_id) = least(new.mentor_id,new.mentee_id)
      and greatest(s.mentor_id,s.mentee_id) = greatest(new.mentor_id,new.mentee_id)
      and not (s.status = 'scheduled' and case when s.mentor_id = new.mentee_id
        then s.mentor_completed_at is not null else s.mentee_completed_at is not null end)) then
      raise exception 'active_session_exists';
    end if;
    if recipient.role = 'alumnus' then
      if (select count(*) from public.sessions s where s.mentor_id = recipient.id
        and s.status = 'pending' and public.is_active_connection(s)) >= settings.pending_request_limit then
        raise exception 'recipient_pending_limit';
      end if;
      if (select count(*) from public.sessions where mentor_id = recipient.id
        and status in ('pending','scheduled','completed')
        and created_at > now() - interval '7 days') >= settings.incoming_request_limit then
        raise exception 'recipient_weekly_limit';
      end if;
      if exists(select 1 from public.sessions where mentor_id = recipient.id and mentee_id = sender.id
        and status in ('pending','scheduled')
        and not (status = 'scheduled' and mentee_completed_at is not null)
        and created_at > now() - make_interval(days => settings.request_cooldown_days)) then
        raise exception 'pair_cooldown';
      end if;
    end if;
  else
    if new.status in ('completed', 'cancelled', 'declined') then
      new.proposed_time_at := null;
      new.proposed_time_by := null;
    end if;
    if new.status in ('scheduled','completed') and old.status = 'pending' then
      new.accepted_at := coalesce(old.accepted_at, now());
    end if;
    if new.status = 'completed' and old.status <> 'completed' then
      new.occurred_at := coalesce(old.occurred_at, now());
    end if;
  end if;
  return new;
end;
$$;
