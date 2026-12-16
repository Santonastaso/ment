-- A receipt acknowledges a server-owned message in this conversation. The
-- request time can be arbitrarily later than the page that was displayed.
create function public.mark_chat_read_through(p_collection text, p_thread_id bigint, p_message_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); peer uuid; boundary timestamptz;
begin
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  if p_collection = 'groups' then
    select m.created_at into boundary from public.group_messages m
      join public.group_members g on g.group_id = m.group_id and g.user_id = caller
      where m.id = p_message_id and m.group_id = p_thread_id;
    if boundary is null then raise exception 'not_found'; end if;
    insert into public.group_reads(group_id, user_id, last_read_at)
      values (p_thread_id, caller, boundary)
      on conflict (group_id, user_id) do update set last_read_at =
        greatest(group_reads.last_read_at, excluded.last_read_at);
  elsif p_collection = 'sessions' then
    select case when mentor_id = caller then mentee_id else mentor_id end into peer
      from public.sessions where id = p_thread_id and caller in (mentor_id, mentee_id);
    select m.created_at into boundary from public.session_messages m
      join public.sessions s on s.id = m.session_id
      where m.id = p_message_id and ((s.mentor_id = caller and s.mentee_id = peer)
        or (s.mentee_id = caller and s.mentor_id = peer));
    if boundary is null then raise exception 'not_found'; end if;
    insert into public.session_reads(session_id, user_id, last_read_at)
      select id, caller, boundary from public.sessions
      where (mentor_id = caller and mentee_id = peer) or (mentee_id = caller and mentor_id = peer)
      on conflict (session_id, user_id) do update set last_read_at =
        greatest(session_reads.last_read_at, excluded.last_read_at);
  else
    raise exception 'invalid_collection';
  end if;
end;
$$;
revoke all on function public.mark_chat_read_through(text,bigint,bigint) from public, anon;
grant execute on function public.mark_chat_read_through(text,bigint,bigint) to authenticated;
