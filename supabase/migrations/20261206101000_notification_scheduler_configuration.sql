-- The scheduler endpoint belongs to the project where this migration runs.
-- Release automation sets the URL through a service-role-only RPC; until then
-- the clock does nothing rather than calling another project's endpoint.
create table public.notification_worker_config (
  singleton boolean primary key default true check (singleton),
  url text not null check (url ~ '^https://[a-z0-9]{20}\.supabase\.co$')
);
alter table public.notification_worker_config enable row level security;
revoke all on public.notification_worker_config from public, anon, authenticated;

create function public.configure_notification_worker_url(p_url text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_url is null or p_url !~ '^https://[a-z0-9]{20}\.supabase\.co$' then return false; end if;
  insert into public.notification_worker_config(singleton, url) values (true, p_url)
    on conflict (singleton) do update set url = excluded.url;
  return true;
end;
$$;
revoke all on function public.configure_notification_worker_url(text) from public, anon, authenticated;
grant execute on function public.configure_notification_worker_url(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'mt-send-notification-outbox';
select cron.schedule(
  'mt-send-notification-outbox',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := config.url || '/functions/v1/send-notification-outbox',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Notification-Worker-Token', (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'notification_worker_token'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    ) from public.notification_worker_config config where singleton;
  $job$
);
