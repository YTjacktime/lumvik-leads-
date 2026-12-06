-- LUMVIK LEADS: department visibility, report schedules and member directory
-- Run after company_hierarchy_migration.sql.
begin;

alter table public.departments
  add column if not exists fortnightly_reports_required boolean not null default false,
  add column if not exists report_frequency_days integer not null default 14
    check (report_frequency_days in (7,14,30));

alter table public.leads
  add column if not exists department_id uuid references public.departments(id) on delete set null,
  add column if not exists assigned_to uuid references auth.users(id) on delete set null;

create index if not exists leads_workspace_department_status_idx
  on public.leads(workspace_id,department_id,status);

create or replace function public.set_new_lead_department()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare member_department uuid;
begin
  if new.assigned_to is null then new.assigned_to := auth.uid(); end if;
  if new.department_id is null then
    select department_id into member_department
    from public.workspace_members
    where workspace_id = new.workspace_id and user_id = coalesce(auth.uid(),new.created_by);
    new.department_id := member_department;
  end if;
  return new;
end;
$$;

drop trigger if exists leads_set_department on public.leads;
create trigger leads_set_department
before insert on public.leads
for each row execute function public.set_new_lead_department();

drop policy if exists "workspace members read leads" on public.leads;
drop policy if exists "workspace members update leads" on public.leads;
create policy "department members read leads" on public.leads
for select using (
  public.is_workspace_member(workspace_id)
  and (
    public.company_role(workspace_id) in ('founder','co_founder','manager')
    or assigned_to = auth.uid()
    or department_id is not null and public.can_view_department(workspace_id,department_id)
  )
);
create policy "department members update leads" on public.leads
for update using (
  public.is_workspace_member(workspace_id)
  and (
    public.company_role(workspace_id) in ('founder','co_founder','manager')
    or assigned_to = auth.uid()
    or department_id is not null and public.can_view_department(workspace_id,department_id)
  )
) with check (
  public.is_workspace_member(workspace_id)
  and (
    public.company_role(workspace_id) in ('founder','co_founder','manager')
    or assigned_to = auth.uid()
    or department_id is not null and public.can_view_department(workspace_id,department_id)
  )
);

create or replace function public.list_company_members(target_workspace uuid)
returns table(
  user_id uuid,
  email text,
  company_role text,
  department_id uuid,
  department_name text,
  joined_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select wm.user_id, coalesce(u.email,''), wm.company_role, wm.department_id, d.name, wm.created_at
  from public.workspace_members wm
  join auth.users u on u.id = wm.user_id
  left join public.departments d on d.id = wm.department_id
  where wm.workspace_id = target_workspace and public.is_workspace_member(target_workspace)
  order by case wm.company_role
    when 'founder' then 0 when 'co_founder' then 1 when 'manager' then 2
    when 'team_leader' then 3 when 'assistant_team_leader' then 4 else 5 end,
    wm.created_at;
$$;

create or replace function public.set_department_reporting(target_workspace uuid,target_department uuid,required boolean,frequency_days integer default 14)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_company_founder(target_workspace) then
    raise exception 'Only the Founder or Co-founder can change reporting requirements';
  end if;
  if frequency_days not in (7,14,30) then raise exception 'Choose a 7, 14 or 30 day reporting cycle'; end if;
  update public.departments
  set fortnightly_reports_required=required,report_frequency_days=frequency_days
  where id=target_department and workspace_id=target_workspace;
  if not found then raise exception 'Department not found'; end if;
end;
$$;

create or replace function public.review_department_report(target_report uuid, decision text, reason text default null, remaining text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare report_workspace uuid;
begin
  select workspace_id into report_workspace from public.department_reports where id=target_report for update;
  if report_workspace is null then raise exception 'Report not found'; end if;
  if public.company_role(report_workspace) not in ('founder','co_founder','manager') then
    raise exception 'Only a Manager, Co-founder or Founder can review reports';
  end if;
  if decision not in ('approved','denied') then raise exception 'Choose approve or deny'; end if;
  if decision='denied' and length(trim(coalesce(reason,''))) < 3 then
    raise exception 'Add a reason before denying this report';
  end if;
  update public.department_reports
  set status=decision,reviewed_by=auth.uid(),reviewed_at=now(),
      review_reason=nullif(trim(reason),''),remaining_work=nullif(trim(remaining),'')
  where id=target_report;
end;
$$;

revoke all on function public.list_company_members(uuid) from public, anon;
revoke all on function public.set_department_reporting(uuid,uuid,boolean,integer) from public, anon;
revoke all on function public.review_department_report(uuid,text,text,text) from public, anon;
grant execute on function public.list_company_members(uuid) to authenticated;
grant execute on function public.set_department_reporting(uuid,uuid,boolean,integer) to authenticated;
grant execute on function public.review_department_report(uuid,text,text,text) to authenticated;

commit;
