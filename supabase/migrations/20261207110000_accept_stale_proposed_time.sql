-- A requester may propose a time, then the mentor accepts days later. The
-- request can still be open even after its proposed time has passed. Accept
-- the person, but return the pair to the agree-time step in that case.
create or replace function public.accept_session(p_session_id bigint, p_scheduled_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions; agreed_time timestamptz;
begin
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if row.mentor_id <> caller or row.status <> 'pending' then raise exception 'forbidden'; end if;
  if coalesce(row.request_expires_at, row.created_at + interval '7 days') <= now() then
    raise exception 'request_expired';
  end if;
  if p_scheduled_at is not null and p_scheduled_at <= now() then raise exception 'invalid_schedule'; end if;
  agreed_time := coalesce(p_scheduled_at, row.scheduled_at);
  if agreed_time <= now() then agreed_time := null; end if;
  update public.sessions set status = 'scheduled', scheduled_at = agreed_time,
    meeting_url = coalesce(meeting_url, 'https://teams.microsoft.com/l/meetup-join/ment-demo-' || id),
    last_activity_at = now() where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'system', 'Request accepted.');
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.accept_session(bigint, timestamptz) from public, anon;
grant execute on function public.accept_session(bigint, timestamptz) to authenticated;

-- Once either participant has recorded that the meeting happened, the other
-- cannot turn it into a no-show. They can still add their own reflection.
create or replace function public.cancel_session(p_session_id bigint, p_status text default 'cancelled')
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions; was_pending boolean;
begin
  if p_status not in ('declined', 'cancelled') then raise exception 'invalid_status'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if caller not in (row.mentor_id, row.mentee_id) then raise exception 'forbidden'; end if;
  if row.status not in ('pending', 'scheduled') then raise exception 'invalid_status'; end if;
  if row.mentor_completed_at is not null or row.mentee_completed_at is not null then
    raise exception 'meeting_already_reflected';
  end if;
  if row.status = 'pending' and coalesce(row.request_expires_at, row.created_at + interval '7 days') <= now() then
    raise exception 'request_expired';
  end if;
  if row.status = 'pending' and (
    (p_status = 'declined' and caller <> row.mentor_id) or
    (p_status = 'cancelled' and caller <> row.mentee_id)
  ) then raise exception 'forbidden'; end if;
  if row.status = 'scheduled' and p_status = 'declined' then raise exception 'invalid_status'; end if;
  was_pending := row.status = 'pending';
  update public.sessions set status = p_status, last_activity_at = now()
  where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'system', case
    when p_status = 'declined' then 'Request declined.'
    when was_pending then 'Request withdrawn.'
    else 'Meeting cancelled.' end);
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.cancel_session(bigint, text) from public, anon;
grant execute on function public.cancel_session(bigint, text) to authenticated;
