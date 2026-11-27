-- Record no more than one rate-limit event per member per hour. The table is
-- private: it exists solely to demonstrate that the directory safeguard is
-- working without retaining searches or profiles someone viewed.
create table public.directory_access_blocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket_hour timestamptz not null default date_trunc('hour', now()),
  primary key (user_id, bucket_hour)
);
create index directory_access_blocks_time_idx on public.directory_access_blocks(bucket_hour desc);
alter table public.directory_access_blocks enable row level security;
revoke all on public.directory_access_blocks from public, anon, authenticated;
grant all on public.directory_access_blocks to service_role;

-- A second consecutive guard is intentionally short. The existing rolling
-- request limits still apply; this simply prevents a script from immediately
-- retrying while the member-facing error asks it to wait.
create table public.directory_access_restrictions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restricted_until timestamptz not null
);
alter table public.directory_access_restrictions enable row level security;
revoke all on public.directory_access_restrictions from public, anon, authenticated;
grant all on public.directory_access_restrictions to service_role;

create or replace function public.purge_directory_access_events()
returns integer language plpgsql volatile security definer set search_path = public as $$
declare purged integer;
begin
  delete from public.directory_access_events where requested_at < now() - interval '48 hours';
  get diagnostics purged = row_count;
  delete from public.directory_access_blocks where bucket_hour < now() - interval '48 hours';
  delete from public.directory_access_restrictions where restricted_until < now();
  return purged;
end;
$$;
revoke all on function public.purge_directory_access_events() from public, anon, authenticated;
grant execute on function public.purge_directory_access_events() to service_role;

create function public.check_directory_access_limit()
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare
  viewer uuid := auth.uid();
  recent_minute integer;
  recent_day integer;
  restricted_until timestamptz;
begin
  if viewer is null then raise exception 'auth_required'; end if;
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  perform pg_advisory_xact_lock(hashtext(viewer::text));
  select r.restricted_until into restricted_until
    from public.directory_access_restrictions r where r.user_id = viewer;
  if restricted_until > now() then return false; end if;
  delete from public.directory_access_events where user_id = viewer and requested_at < now() - interval '48 hours';
  select count(*) filter (where requested_at >= now() - interval '1 minute'), count(*)
    into recent_minute, recent_day from public.directory_access_events
    where user_id = viewer and requested_at >= now() - interval '24 hours';
  if recent_minute >= 30 or recent_day >= 400 then
    insert into public.directory_access_blocks(user_id) values (viewer) on conflict do nothing;
    insert into public.directory_access_restrictions(user_id, restricted_until)
      values (viewer, now() + interval '15 minutes')
      on conflict (user_id) do update
      set restricted_until = greatest(directory_access_restrictions.restricted_until, excluded.restricted_until);
    return false;
  end if;
  insert into public.directory_access_events(user_id) values (viewer);
  return true;
end;
$$;
revoke all on function public.check_directory_access_limit() from public, anon, authenticated;

-- School administrators can see only their own school's aggregate. This never
-- returns member identifiers, search terms, or viewed profile data.
create function public.directory_access_health(p_org uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  caller_scope text;
  caller_org uuid;
  scoped_org uuid;
begin
  select admin_scope, organization_id into caller_scope, caller_org
  from public.profiles where id = caller and deactivated_at is null;
  if caller_scope not in ('org', 'platform') then raise exception 'admin_only'; end if;
  if caller_scope <> 'platform' and p_org is not null and p_org is distinct from caller_org then
    raise exception 'forbidden';
  end if;
  scoped_org := coalesce(p_org, caller_org);
  if scoped_org is null then raise exception 'no_org'; end if;
  return jsonb_build_object(
    'period_hours', 24,
    'directory_requests', (
      select count(*) from public.directory_access_events e
      join public.profiles p on p.id = e.user_id
      where p.organization_id = scoped_org and e.requested_at >= now() - interval '24 hours'
    ),
    'rate_limit_blocks', (
      select count(*) from public.directory_access_blocks b
      join public.profiles p on p.id = b.user_id
      where p.organization_id = scoped_org and b.bucket_hour >= date_trunc('hour', now() - interval '24 hours')
    ),
    'active_temporary_restrictions', (
      select count(*) from public.directory_access_restrictions r
      join public.profiles p on p.id = r.user_id
      where p.organization_id = scoped_org and r.restricted_until > now()
    )
  );
end;
$$;
revoke all on function public.directory_access_health(uuid) from public, anon;
grant execute on function public.directory_access_health(uuid) to authenticated;

-- Returning a small sentinel lets the client show its normal translated
-- rate-limit message without rolling back the just-recorded aggregate event.
create or replace function public.directory_browse(
  p_limit integer default 12, p_offset integer default 0, p_persona text default null,
  p_program text default null, p_cohort_year integer default null, p_location text default null,
  p_working_language text default null, p_query text default null, p_sort text default 'relevance'
)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.check_directory_access_limit() then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  return public.directory_browse_unthrottled(p_limit, p_offset, p_persona, p_program,
    p_cohort_year, p_location, p_working_language, p_query, p_sort);
end;
$$;
revoke all on function public.directory_browse(integer, integer, text, text, integer, text, text, text, text) from public, anon;
grant execute on function public.directory_browse(integer, integer, text, text, integer, text, text, text, text)
  to authenticated;
notify pgrst, 'reload schema';
