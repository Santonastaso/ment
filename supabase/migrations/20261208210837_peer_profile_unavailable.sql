create or replace function public.peer_profile(p_user_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare viewer uuid := auth.uid();
begin
  if viewer is null then raise exception 'auth_required'; end if;
  if not public.is_active_user() then raise exception 'account_deactivated'; end if;
  if p_user_id <> viewer
    and not exists (select 1 from public.sessions s
      where (s.mentor_id = viewer and s.mentee_id = p_user_id)
         or (s.mentee_id = viewer and s.mentor_id = p_user_id))
    and not exists (select 1 from public.group_members me
      join public.group_members peer on peer.group_id = me.group_id
      where me.user_id = viewer and peer.user_id = p_user_id)
    and not public.consume_member_read_budget(1) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  -- History can refer to unavailable members. Keep the existing redaction
  -- and charge lookup attempts even when the profile is unavailable.
  begin
    return public.peer_profile_unthrottled(p_user_id) || public.peer_linkedin(p_user_id);
  exception when raise_exception then
    if sqlerrm = 'not_found' then return null; end if;
    raise;
  end;
end;
$$;
