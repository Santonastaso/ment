-- Serialize provider selection without deleting historical events or live leases.
create or replace function public.claim_calendar_event(p_session_id bigint, p_provider text, p_owner_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  token uuid := gen_random_uuid();
  slot timestamptz;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'service_role_required'; end if;
  select scheduled_at into slot from public.sessions
    where id = p_session_id and status = 'scheduled'
      and p_owner_id in (mentor_id, mentee_id) for update;
  if slot is null then return null; end if;

  delete from public.calendar_event_claims where session_id = p_session_id
    and claimed_at < now() - interval '2 minutes';
  if exists (select 1 from public.calendar_event_claims where session_id = p_session_id)
    or exists (select 1 from public.calendar_events where session_id = p_session_id
      and (provider <> p_provider or owner_id <> p_owner_id or scheduled_for = slot))
  then return null; end if;

  insert into public.calendar_event_claims(session_id, provider, owner_id, lease_token)
    values (p_session_id, p_provider, p_owner_id, token);
  return token;
end;
$$;
