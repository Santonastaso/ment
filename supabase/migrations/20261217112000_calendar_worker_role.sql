-- PostgREST switches to the verified caller's role before invoking this RPC.
-- No data access and no definer privileges. Valid service JWTs may rotate.
create function public.is_calendar_worker()
returns boolean language sql stable security invoker set search_path = '' as $$
  select current_user = 'service_role';
$$;
revoke all on function public.is_calendar_worker() from public, anon, authenticated;
grant execute on function public.is_calendar_worker() to service_role;
