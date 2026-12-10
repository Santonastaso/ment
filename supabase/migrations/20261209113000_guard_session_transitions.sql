-- The chat state shown to a participant must match transitions accepted by
-- the database, including when an older client calls the RPC directly.
create or replace function public.complete_session(
  p_session_id bigint, p_reflection text default null, p_rating integer default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions; both_complete boolean;
begin
  if caller is null then raise exception 'auth_required'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) then raise exception 'forbidden'; end if;
  if row.status not in ('scheduled', 'completed') then raise exception 'invalid_status'; end if;
  if row.status = 'scheduled' and row.mentor_completed_at is null and row.mentee_completed_at is null
    and (row.scheduled_at is null or row.scheduled_at > now()) then
    raise exception 'meeting_not_started';
  end if;
  if caller = row.mentor_id then
    update public.sessions set mentor_completed_at = coalesce(mentor_completed_at, now()),
      mentor_reflection = coalesce(p_reflection, mentor_reflection),
      mentor_rating = coalesce(case when p_rating between 1 and 5 then p_rating end, mentor_rating)
      where id = p_session_id;
  else
    update public.sessions set mentee_completed_at = coalesce(mentee_completed_at, now()),
      reflection = coalesce(p_reflection, reflection),
      mentee_rating = coalesce(case when p_rating between 1 and 5 then p_rating end, mentee_rating)
      where id = p_session_id;
  end if;
  select mentor_completed_at is not null and mentee_completed_at is not null into both_complete
    from public.sessions where id = p_session_id;
  if both_complete and row.status <> 'completed' then
    update public.sessions set status = 'completed' where id = p_session_id;
    perform public._recompute_matches_for(row.mentor_id);
    perform public._recompute_matches_for(row.mentee_id);
  end if;
  select * into row from public.sessions where id = p_session_id;
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.complete_session(bigint, text, integer) from public, anon;
grant execute on function public.complete_session(bigint, text, integer) to authenticated;

create or replace function public.reschedule_session(p_session_id bigint, p_scheduled_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions;
begin
  if p_scheduled_at is null or p_scheduled_at <= now() then raise exception 'invalid_schedule'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) or row.status <> 'scheduled' then raise exception 'forbidden'; end if;
  if row.mentor_completed_at is not null or row.mentee_completed_at is not null then raise exception 'meeting_already_reflected'; end if;
  update public.sessions set scheduled_at = p_scheduled_at,
    meeting_url = coalesce(meeting_url, 'https://teams.microsoft.com/l/meetup-join/ment-demo-' || id),
    last_activity_at = now() where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'schedule', 'Meeting scheduled for ' || to_char(p_scheduled_at at time zone 'UTC', 'Mon DD, YYYY HH24:MI') || ' UTC.');
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.reschedule_session(bigint, timestamptz) from public, anon;
grant execute on function public.reschedule_session(bigint, timestamptz) to authenticated;
