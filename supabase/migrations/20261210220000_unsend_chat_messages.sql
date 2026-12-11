-- Preserve history ordering and idempotency IDs while erasing the message body.
alter table public.session_messages add column unsent_at timestamptz;
alter table public.group_messages add column unsent_at timestamptz;

create function public.unsend_session_message(p_thread_id bigint, p_message_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); result public.session_messages;
begin
  if not public.is_active_user() or caller is null then raise exception 'account_deactivated'; end if;
  if not exists (select 1 from public.sessions s where s.id = p_thread_id and caller in (s.mentor_id, s.mentee_id)) then raise exception 'not_found'; end if;
  update public.session_messages x
    set body = 'Message deleted.', unsent_at = now()
    where x.session_id = p_thread_id and x.id = p_message_id and x.sender_id = caller and x.kind = 'message' and x.unsent_at is null
    returning * into result;
  if result.id is null then
    select x.* into result from public.session_messages x
    where x.session_id = p_thread_id and x.id = p_message_id and x.sender_id = caller and x.kind = 'message' and x.unsent_at is not null;
  end if;
  if result.id is null then raise exception 'not_found'; end if;
  update public.notification_outbox
  set status = 'failed', claimed_at = null, last_error = 'message_unsent'
  where status = 'queued'
    and topic in ('session_message_received', 'session_message_unread_reminder_24h', 'session_message_unread_reminder_48h')
    and payload->>'session_id' = p_thread_id::text and payload->>'message_id' = p_message_id::text;
  return to_jsonb(result);
end;
$$;
revoke all on function public.unsend_session_message(bigint, bigint) from public, anon;
grant execute on function public.unsend_session_message(bigint, bigint) to authenticated;

create function public.unsend_group_message(p_thread_id bigint, p_message_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); result public.group_messages;
begin
  if not public.is_active_user() or caller is null then raise exception 'account_deactivated'; end if;
  perform 1 from public.group_members gm where gm.group_id = p_thread_id and gm.user_id = caller for key share;
  if not found then raise exception 'not_found'; end if;
  update public.group_messages x
    set body = 'Message deleted.', unsent_at = now()
    where x.group_id = p_thread_id and x.id = p_message_id and x.sender_id = caller  and x.unsent_at is null
    returning * into result;
  if result.id is null then
    select x.* into result from public.group_messages x
    where x.group_id = p_thread_id and x.id = p_message_id and x.sender_id = caller  and x.unsent_at is not null;
  end if;
  if result.id is null then raise exception 'not_found'; end if;
  return to_jsonb(result);
end;
$$;
revoke all on function public.unsend_group_message(bigint, bigint) from public, anon;
grant execute on function public.unsend_group_message(bigint, bigint) to authenticated;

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
    select m.id, m.session_id, m.sender_id, m.kind, m.body, m.created_at, m.client_id, m.unsent_at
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
    select gm.id, gm.group_id, gm.sender_id, p.name as sender_name, gm.body, gm.created_at, gm.client_id, gm.unsent_at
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
