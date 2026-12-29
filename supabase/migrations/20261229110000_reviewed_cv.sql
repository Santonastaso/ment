-- Keep the existing onboarding contract for manual entry. A CV review and
-- the profile it produces must either both commit or both roll back.
create function public.apply_reviewed_cv(
  p_draft_id bigint, p_review jsonb,
  p_name text, p_department text, p_seniority text, p_job_title text,
  p_bio text, p_shadow_role_response text, p_tenure_years integer,
  p_location text, p_career jsonb, p_can_teach jsonb, p_wants_to_learn jsonb,
  p_program text default null, p_cohort_year integer default null, p_persona text default null,
  p_linkedin_url text default null, p_linkedin_headline text default null
) returns void language plpgsql security invoker set search_path = public as $$
begin
  if jsonb_typeof(p_review) is distinct from 'object' then raise exception 'invalid_review'; end if;
  update public.profile_drafts set accepted_json = p_review, accepted_at = now()
    where id = p_draft_id and user_id = auth.uid() and source = 'cv' and accepted_at is null;
  if not found then raise exception 'draft_unavailable'; end if;
  perform public.save_onboarding(
    p_name, p_department, p_seniority, p_job_title, p_bio, p_shadow_role_response,
    p_tenure_years, p_location, p_career, p_can_teach, p_wants_to_learn, p_program,
    p_cohort_year, p_persona, p_linkedin_url, p_linkedin_headline
  );
end;
$$;
revoke all on function public.apply_reviewed_cv from public, anon;
grant execute on function public.apply_reviewed_cv to authenticated;
notify pgrst, 'reload schema';
