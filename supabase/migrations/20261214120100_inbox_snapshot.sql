-- Keep the existing history visibility rules and profile redaction in one round trip.
create function public.my_inbox()
returns jsonb language sql volatile security invoker set search_path = public as $$
  with inbox as materialized (select public.my_sessions() as items),
  peers as (
    select distinct (case when item->>'mentor_id' = auth.uid()::text
      then item->>'mentee_id' else item->>'mentor_id' end)::uuid as id
    from inbox, jsonb_array_elements(items) item
  )
  select jsonb_build_object('sessions', items, 'peers', coalesce(
    (select jsonb_object_agg(id, public.peer_profile(id)) from peers), '{}'::jsonb))
  from inbox;
$$;
revoke all on function public.my_inbox() from public, anon;
grant execute on function public.my_inbox() to authenticated;
