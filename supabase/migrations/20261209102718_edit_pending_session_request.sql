-- Requesters can correct the focus of a pending request before it is answered.
create function public.edit_pending_session_request(
  p_session_id bigint, p_title text, p_question text
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare caller uuid := auth.uid(); row public.sessions;
begin
  if caller is null then raise exception 'auth_required'; end if;
  select * into row from public.sessions where id = p_session_id for update;
  if row.id is null then raise exception 'session_not_found'; end if;
  if row.mentee_id <> caller then raise exception 'forbidden'; end if;
  if row.status <> 'pending' or coalesce(row.request_expires_at, row.created_at + interval '7 days') <= now() then
    raise exception 'request_not_editable';
  end if;
  if char_length(trim(coalesce(p_title, ''))) not between 1 and 120 then raise exception 'invalid_title'; end if;
  if char_length(trim(coalesce(p_question, ''))) not between 1 and 6000 then raise exception 'invalid_question'; end if;

  update public.sessions
  set title = trim(p_title), pre_session_question = trim(p_question), last_activity_at = now()
  where id = p_session_id returning * into row;
  insert into public.session_messages(session_id, sender_id, kind, body)
  values (p_session_id, caller, 'system', 'Request details updated.');
  return public.session_payload(row, caller);
end;
$$;
revoke all on function public.edit_pending_session_request(bigint, text, text) from public, anon;
grant execute on function public.edit_pending_session_request(bigint, text, text) to authenticated;
