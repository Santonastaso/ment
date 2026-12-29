-- Calendar invitations are optional. Only the authenticated edge handler can
-- grant permission for the calling member. No email addresses are copied here.
create table public.calendar_invite_permissions (
  session_id bigint not null references public.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  approved_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
alter table public.calendar_invite_permissions enable row level security;
revoke all on public.calendar_invite_permissions from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_invite_permissions to service_role;

-- Publishing a link is part of the same transaction as saving its event.
create function public.publish_calendar_link() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if nullif(new.join_url, '') is not null then
    update public.sessions set meeting_url = new.join_url
      where id = new.session_id and status = 'scheduled'
        and scheduled_at = new.scheduled_for and meeting_url is distinct from new.join_url;
  end if;
  return new;
end;
$$;
revoke all on function public.publish_calendar_link() from public, anon, authenticated;
grant execute on function public.publish_calendar_link() to service_role;
create trigger calendar_publish_link after insert or update of join_url, scheduled_for
on public.calendar_events for each row execute function public.publish_calendar_link();

update public.sessions s set meeting_url = e.join_url
from public.calendar_events e
where s.id = e.session_id and s.status = 'scheduled' and s.scheduled_at = e.scheduled_for
  and nullif(e.join_url, '') is not null and nullif(s.meeting_url, '') is null;
