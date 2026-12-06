-- A request count is not a useful scraping bound when one directory request
-- can return 100 people. Count the maximum identities each response can
-- disclose, and use the same budget for unrelated full-profile reads.
alter table public.directory_access_events
  add column requested_rows integer not null default 0 check (requested_rows between 0 and 100);

create function public.consume_member_read_budget(p_rows integer)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare
  viewer uuid := auth.uid();
  used_rows integer;
begin
  if p_rows not between 1 and 100 then raise exception 'invalid_page_size'; end if;
  -- The existing guard holds a transaction-scoped lock for this viewer and
  -- records blocks without leaking viewed IDs, queries or profile contents.
  if not public.check_directory_access_limit() then return false; end if;
  update public.directory_access_events set requested_rows = p_rows
  where ctid = (
    select ctid from public.directory_access_events
    where user_id = viewer and requested_rows = 0
    order by requested_at desc, ctid desc limit 1
  );
  select coalesce(sum(requested_rows), 0) into used_rows
  from public.directory_access_events
  where user_id = viewer and requested_at >= now() - interval '24 hours';
  return used_rows <= 600;
end;
$$;
revoke all on function public.consume_member_read_budget(integer) from public, anon, authenticated;

create or replace function public.directory_browse(
  p_limit integer default 12, p_offset integer default 0, p_persona text default null,
  p_program text default null, p_cohort_year integer default null, p_location text default null,
  p_working_language text default null, p_query text default null, p_sort text default 'relevance'
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.consume_member_read_budget(least(greatest(coalesce(p_limit, 12), 1), 100)) then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  return public.directory_browse_unthrottled(p_limit, p_offset, p_persona, p_program,
    p_cohort_year, p_location, p_working_language, p_query, p_sort);
end;
$$;
revoke all on function public.directory_browse(integer, integer, text, text, integer, text, text, text, text) from public, anon;
grant execute on function public.directory_browse(integer, integer, text, text, integer, text, text, text, text) to authenticated;

alter function public.peer_profile(uuid) rename to peer_profile_unthrottled;
revoke all on function public.peer_profile_unthrottled(uuid) from public, anon, authenticated;
create function public.peer_profile(p_user_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare viewer uuid := auth.uid();
begin
  if viewer is null then raise exception 'auth_required'; end if;
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  -- Chat and group panes resolve known peers repeatedly. Only discovery of a
  -- new person consumes the anti-harvesting budget.
  if p_user_id <> viewer
    and not exists (select 1 from public.sessions s
      where (s.mentor_id = viewer and s.mentee_id = p_user_id)
         or (s.mentee_id = viewer and s.mentor_id = p_user_id))
    and not exists (select 1 from public.group_members me
      join public.group_members peer on peer.group_id = me.group_id
      where me.user_id = viewer and peer.user_id = p_user_id)
    and not public.consume_member_read_budget(1) then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  return public.peer_profile_unthrottled(p_user_id) || public.peer_linkedin(p_user_id);
end;
$$;
revoke all on function public.peer_profile(uuid) from public, anon;
grant execute on function public.peer_profile(uuid) to authenticated;

-- LinkedIn fields share the guarded profile response. A separate direct RPC
-- would allow known IDs to bypass the read budget.
revoke all on function public.peer_linkedin(uuid) from public, anon, authenticated;
notify pgrst, 'reload schema';
