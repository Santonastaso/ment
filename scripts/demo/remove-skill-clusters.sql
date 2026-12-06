-- Removes only the rows inserted by seed-skill-clusters.sql.
delete from public.skills s
using public.profiles p, auth.users u
where s.user_id = p.id and u.id = p.id
  and p.organization_id = (select id from public.organizations where slug = 'ment-demo')
  and (u.email like '%@ment.invalid' or u.email like '%@dummy.ment.io')
  and s.example_project = '[Sprint 9 synthetic graph]';
