-- Revision zero is the original message. Keep send order and unread counts intact.
alter table public.session_messages add column revision integer not null default 0;
alter table public.group_messages add column revision integer not null default 0;

create function public.edit_chat_message(
  p_collection text, p_thread_id bigint, p_message_id bigint, p_revision integer, p_body text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  normalized text := btrim(coalesce(p_body, ''), E' \t\n\r');
  result jsonb;
begin
  if caller is null or not public.is_active_user() then raise exception 'account_deactivated'; end if;
  if char_length(normalized) not between 1 and 6000 then raise exception 'invalid_message'; end if;

  if p_collection = 'sessions' then
    update public.session_messages m
       set body = normalized, revision = m.revision + 1
     where m.id = p_message_id and m.session_id = p_thread_id and m.kind = 'message'
       and m.sender_id = caller and m.unsent_at is null and m.revision = p_revision
       and exists (select 1 from public.sessions s where s.id = p_thread_id and caller in (s.mentor_id, s.mentee_id))
    returning to_jsonb(m) into result;
  elsif p_collection = 'groups' then
    perform 1 from public.group_members where group_id = p_thread_id and user_id = caller for key share;
    if not found then raise exception 'not_found'; end if;
    update public.group_messages m
       set body = normalized, revision = m.revision + 1
     where m.id = p_message_id and m.group_id = p_thread_id
       and m.sender_id = caller and m.unsent_at is null and m.revision = p_revision
    returning to_jsonb(m) into result;
  end if;
  if result is null then raise exception 'message_unavailable'; end if;
  return result;
end;
$$;
revoke all on function public.edit_chat_message(text, bigint, bigint, integer, text) from public, anon;
grant execute on function public.edit_chat_message(text, bigint, bigint, integer, text) to authenticated;

-- Include revisions in both history readers as well as realtime updates.
create or replace function public.my_session_messages(
  p_session_id bigint, p_before bigint default null, p_limit integer default 50
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  peer uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;

  select case when s.mentor_id = caller then s.mentee_id else s.mentor_id end
    into peer
  from public.sessions s
  where s.id = p_session_id and caller in (s.mentor_id, s.mentee_id);

  if peer is null then raise exception 'not_found'; end if;

  return (with page as (
    select m.id, m.session_id, m.sender_id, m.kind, m.body, m.created_at, m.client_id, m.unsent_at, m.revision
    from public.session_messages m
    join public.sessions s on s.id = m.session_id
    where caller in (s.mentor_id, s.mentee_id)
      and case when s.mentor_id = caller then s.mentee_id else s.mentor_id end = peer
      and (p_before is null or m.id < p_before)
    order by m.id desc limit v_limit + 1
  ), visible as (
    select * from page order by id desc limit v_limit
  ) select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(row_to_json(m) order by m.id) from visible m), '[]'::jsonb),
    'hasMore', (select count(*) > v_limit from page)
  ));
end;
$$;


create or replace function public.my_group_messages(
  p_group_id bigint, p_limit integer default 50, p_before bigint default null
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid()) then
    raise exception 'not_a_member';
  end if;
  return (with page as (
    select gm.id, gm.group_id, gm.sender_id, p.name as sender_name, gm.body, gm.created_at, gm.client_id, gm.unsent_at, gm.revision
    from public.group_messages gm join public.profiles p on p.id = gm.sender_id
    where gm.group_id = p_group_id and (p_before is null or gm.id < p_before)
    order by gm.id desc limit v_limit + 1
  ), visible as (
    select * from page order by id desc limit v_limit
  ) select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(row_to_json(q) order by q.id) from visible q), '[]'::jsonb),
    'hasMore', (select count(*) > v_limit from page)
  ));
end;
$$;

notify pgrst, 'reload schema';
