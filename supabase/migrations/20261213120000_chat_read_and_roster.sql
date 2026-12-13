-- Count unread conversations from the per-thread JSON objects.
create or replace function public.my_unread_message_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  session_unread jsonb;
  group_unread jsonb;
begin
  if caller is null then raise exception 'auth_required'; end if;

  select coalesce(jsonb_object_agg(unread.session_id::text, unread.message_count), '{}'::jsonb)
  into session_unread
  from (
    select m.session_id, count(*)::integer as message_count
    from public.session_messages m
    join public.sessions s on s.id = m.session_id
    left join public.session_reads r on r.session_id = m.session_id and r.user_id = caller
    where caller in (s.mentor_id, s.mentee_id)
      and m.sender_id <> caller
      and m.unsent_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
    group by m.session_id
  ) unread;

  select coalesce(jsonb_object_agg(unread.group_id::text, unread.message_count), '{}'::jsonb)
  into group_unread
  from (
    select m.group_id, count(*)::integer as message_count
    from public.group_messages m
    join public.group_members gm on gm.group_id = m.group_id and gm.user_id = caller
    left join public.group_reads r on r.group_id = m.group_id and r.user_id = caller
    where m.sender_id <> caller
      and m.unsent_at is null
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
    group by m.group_id
  ) unread;

  return jsonb_build_object(
    'sessions', (select count(*)::integer from jsonb_object_keys(session_unread)),
    'groups', (select count(*)::integer from jsonb_object_keys(group_unread)),
    'session_unread', session_unread,
    'group_unread', group_unread
  );
end;
$$;

-- Return only the fields displayed in chat, retaining peer_profile name privacy.
create function public.chat_group_roster(p_group_id bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare caller uuid := auth.uid(); org uuid; redact boolean;
begin
  if caller is null or not public.is_active_user() then raise exception 'not_allowed'; end if;
  select g.organization_id, o.type = 'inter' into org, redact
  from public.groups g join public.organizations o on o.id = g.organization_id
  join public.group_members me on me.group_id = g.id and me.user_id = caller
  join public.profiles viewer on viewer.id = caller and viewer.organization_id = g.organization_id
  where g.id = p_group_id;
  if org is null then raise exception 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', m.user_id, 'role', m.role,
    'name', case when redact and m.user_id <> caller then public.redacted_name(p.name) else p.name end
  )), '[]'::jsonb) from public.group_members m
  left join public.profiles p on p.id = m.user_id and p.organization_id = org and p.deactivated_at is null
  where m.group_id = p_group_id);
end;
$$;
revoke all on function public.chat_group_roster(bigint) from public, anon;
grant execute on function public.chat_group_roster(bigint) to authenticated;
