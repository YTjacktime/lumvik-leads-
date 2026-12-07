-- Expose workspace member display names to other members through the
-- existing, workspace-scoped member-list RPC. The user_profiles table itself
-- remains private under its existing RLS policy.
begin;

drop function if exists public.list_company_members(uuid);

create function public.list_company_members(target_workspace uuid)
returns table(
  user_id uuid,
  email text,
  display_name text,
  company_role text,
  department_id uuid,
  department_name text,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    wm.user_id,
    coalesce(u.email, ''),
    up.display_name,
    wm.company_role,
    wm.department_id,
    d.name,
    wm.created_at
  from public.workspace_members wm
  join auth.users u on u.id = wm.user_id
  left join public.user_profiles up on up.user_id = wm.user_id
  left join public.departments d on d.id = wm.department_id
  where wm.workspace_id = target_workspace
    and public.is_workspace_member(target_workspace)
  order by
    case wm.company_role
      when 'founder' then 0
      when 'co_founder' then 1
      when 'manager' then 2
      when 'team_leader' then 3
      when 'assistant_team_leader' then 4
      else 5
    end,
    wm.created_at;
$$;

revoke all on function public.list_company_members(uuid) from public, anon;
grant execute on function public.list_company_members(uuid) to authenticated;

commit;
