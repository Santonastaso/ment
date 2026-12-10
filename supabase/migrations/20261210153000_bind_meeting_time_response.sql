-- Bind a response to the proposal displayed by the client, even if a time is later reused.
alter table public.sessions add column proposal_revision uuid;
update public.sessions set proposal_revision = gen_random_uuid() where proposed_time_at is not null;

create function public.set_session_proposal_revision()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.proposed_time_at is null then
    new.proposal_revision := null;
  elsif new.proposed_time_at is distinct from old.proposed_time_at
    or new.proposed_time_by is distinct from old.proposed_time_by then
    new.proposal_revision := gen_random_uuid();
  else
    new.proposal_revision := old.proposal_revision;
  end if;
  return new;
end;
$$;
-- Alphabetically after pm_session_guard, which clears a proposal when closing a session.
create trigger zz_session_proposal_revision before update on public.sessions
for each row execute function public.set_session_proposal_revision();
revoke all on function public.set_session_proposal_revision() from public, anon, authenticated;

create or replace function public.session_payload(p_session public.sessions, p_viewer uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p_session.id, 'route_token', p_session.route_token, 'mentor_id', p_session.mentor_id, 'mentee_id', p_session.mentee_id,
    'connection_id', p_session.connection_id, 'title', p_session.title,
    'scheduled_at', p_session.scheduled_at, 'duration_minutes', p_session.duration_minutes,
    'proposed_time_at', p_session.proposed_time_at, 'proposal_revision', p_session.proposal_revision, 'proposed_time_by', p_session.proposed_time_by,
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

-- Do not let cached clients decide on an unversioned proposal. They can reload.
create or replace function public.respond_session_time(p_session_id bigint, p_accept boolean)
returns jsonb language plpgsql set search_path = public as $$
begin
  raise exception 'proposal_changed';
end;
$$;

create or replace function public.respond_session_time(p_session_id bigint, p_accept boolean, p_proposal_revision uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions;
begin
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller is null or caller not in (row.mentor_id, row.mentee_id) then raise exception 'forbidden'; end if;
  if row.status <> 'scheduled' or row.proposed_time_at is null or p_proposal_revision is null
    or row.proposal_revision is distinct from p_proposal_revision then raise exception 'proposal_changed'; end if;
  if row.proposed_time_by = caller then raise exception 'forbidden'; end if;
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
revoke all on function public.respond_session_time(bigint, boolean, uuid) from public, anon;
grant execute on function public.respond_session_time(bigint, boolean, uuid) to authenticated;

