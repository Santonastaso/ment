-- A delivery address becomes active only after its owner follows the link
-- sent there. Keep pending tokens private and leave the old address in place.
create table public.notification_email_verifications (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email text not null,
  token_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.notification_email_verifications enable row level security;
revoke all on public.notification_email_verifications from public, anon, authenticated;
revoke update (notification_email) on public.profiles from authenticated;

create function public.confirm_notification_email(p_token text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  pending public.notification_email_verifications;
begin
  if me is null or p_token !~ '^[0-9a-f]{64}$' then return false; end if;
  select * into pending from public.notification_email_verifications
  where user_id = me for update;
  if not found or pending.expires_at <= now() or
    pending.token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex') then
    return false;
  end if;
  update public.profiles set notification_email = pending.email
  where id = me and deactivated_at is null;
  if not found then return false; end if;
  delete from public.notification_email_verifications where user_id = me;
  return true;
end;
$$;
revoke all on function public.confirm_notification_email(text) from public, anon;
grant execute on function public.confirm_notification_email(text) to authenticated;

create function public.clear_notification_email()
returns boolean language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return false; end if;
  update public.profiles set notification_email = null
  where id = me and deactivated_at is null;
  if not found then return false; end if;
  delete from public.notification_email_verifications where user_id = me;
  return true;
end;
$$;
revoke all on function public.clear_notification_email() from public, anon;
grant execute on function public.clear_notification_email() to authenticated;

create function public.purge_notification_email_verifications()
returns void language sql security definer set search_path = public as $$
  delete from public.notification_email_verifications where expires_at < now();
$$;
revoke all on function public.purge_notification_email_verifications() from public, anon, authenticated;
grant execute on function public.purge_notification_email_verifications() to service_role;
select cron.schedule('mt-notification-email-verifications-purge', '31 3 * * *',
  'select public.purge_notification_email_verifications()');
