-- Optional, reversible knowledge-graph demo data. Run only on a project with
-- the ment-demo organisation. It uses existing synthetic logins and does not
-- create or change real member profiles. Each pair of skills is offered by
-- five people so the privacy-safe graph releases its skill-link edge.
do $$
declare demo_org uuid := (select id from public.organizations where slug = 'ment-demo');
  eligible integer;
begin
  if demo_org is null then raise exception 'ment-demo organisation required'; end if;
  create temporary table sprint9_demo_members on commit drop as
    select p.id, row_number() over (order by p.id) n
    from public.profiles p join auth.users u on u.id = p.id
    where p.organization_id = demo_org and p.admin_scope = 'none'
      and p.deactivated_at is null and p.onboarding_complete
      and (u.email like '%@ment.invalid' or u.email like '%@dummy.ment.io')
    order by p.id limit 15;
  select count(*) into eligible from sprint9_demo_members;
  if eligible < 15 then raise exception '15 synthetic demo profiles required; found %', eligible; end if;

  insert into public.skills(user_id, skill, type, example_project)
  select m.id, cluster.skill, 'can_teach', '[Sprint 9 synthetic graph]'
  from sprint9_demo_members m
  cross join lateral (values
    (1, 5, 'Financial modelling'), (1, 5, 'Valuation'),
    (6, 10, 'Brand strategy'), (6, 10, 'Consumer research'),
    (11, 15, 'Python'), (11, 15, 'SQL')
  ) cluster(first_member, last_member, skill)
  where m.n between cluster.first_member and cluster.last_member
    and not exists (select 1 from public.skills s where s.user_id = m.id
      and s.type = 'can_teach' and lower(trim(s.skill)) = lower(cluster.skill));
end $$;
