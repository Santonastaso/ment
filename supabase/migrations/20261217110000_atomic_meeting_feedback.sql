-- The chat state shown to a participant must match transitions accepted by
-- the database, including when an older client calls the RPC directly.
create function public.save_meeting_feedback(
  p_session_id bigint, p_reflection text, p_rating integer, p_benefit text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions; both_complete boolean;
begin
  if caller is null then raise exception 'auth_required'; end if;
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) then raise exception 'forbidden'; end if;
  if row.status not in ('scheduled', 'completed') then raise exception 'invalid_status'; end if;
  if row.status = 'scheduled' and (row.scheduled_at is null or
      row.scheduled_at + make_interval(mins => coalesce(nullif(row.duration_minutes, 0), 60)) > now()) then
    raise exception 'meeting_not_started';
  end if;
  if caller = row.mentor_id then
    update public.sessions set mentor_completed_at = coalesce(mentor_completed_at, now()),
      mentor_reflection = coalesce(p_reflection, ''),
      mentor_rating = p_rating
      where id = p_session_id;
  else
    update public.sessions set mentee_completed_at = coalesce(mentee_completed_at, now()),
      reflection = coalesce(p_reflection, ''),
      mentee_rating = p_rating
      where id = p_session_id;
  end if;
  select mentor_completed_at is not null and mentee_completed_at is not null into both_complete
    from public.sessions where id = p_session_id;
  if both_complete and row.status <> 'completed' then
    update public.sessions set status = 'completed' where id = p_session_id;
    perform public._recompute_matches_for(row.mentor_id);
    perform public._recompute_matches_for(row.mentee_id);
  end if;
  if p_benefit is not null then
    perform public.record_meeting_benefit(p_session_id, p_benefit);
  end if;
  select * into row from public.sessions where id = p_session_id;
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.save_meeting_feedback(bigint, text, integer, text) from public, anon;
grant execute on function public.save_meeting_feedback(bigint, text, integer, text) to authenticated;



-- Keep older completion clients on the same timing and participant checks.
create or replace function public.complete_session(
  p_session_id bigint, p_reflection text default null, p_rating integer default null
) returns jsonb language sql security invoker set search_path = public as $$
  select public.save_meeting_feedback(p_session_id, p_reflection, p_rating, null);
$$;
