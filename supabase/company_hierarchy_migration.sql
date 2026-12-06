-- LUMVIK LEADS: company hierarchy, departments, reporting and chat
-- Run in Supabase SQL Editor AFTER the existing schema and Phase 1/security migrations.
begin;

alter table public.workspace_members
  add column if not exists company_role text not null default 'teammate'
    check (company_role in ('founder','co_founder','manager','team_leader','assistant_team_leader','teammate')),
  add column if not exists department_id uuid;

-- Preserve the original workspace owner as the Founder.
update public.workspace_members wm
set company_role = 'founder'
from public.workspaces w
where w.id = wm.workspace_id
  and wm.user_id = w.owner_id
  and wm.company_role <> 'founder';

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  description text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(workspace_id, name)
);

alter table public.workspace_members
  add constraint workspace_members_department_fk
  foreign key (department_id) references public.departments(id) on delete set null;

create unique index if not exists one_team_leader_per_department
  on public.workspace_members(department_id) where company_role = 'team_leader' and department_id is not null;
create unique index if not exists one_assistant_leader_per_department
  on public.workspace_members(department_id) where company_role = 'assistant_team_leader' and department_id is not null;
create index if not exists workspace_members_department_idx
  on public.workspace_members(workspace_id, department_id);

create table if not exists public.department_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  submitted_by uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  report_text text not null,
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_reason text,
  remaining_work text,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create index if not exists department_reports_workspace_status_idx
  on public.department_reports(workspace_id, status, created_at desc);

create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  channel_type text not null check (channel_type in ('global','department')),
  sender_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (length(trim(message)) between 1 and 5000),
  created_at timestamptz not null default now(),
  check ((channel_type = 'global' and department_id is null) or (channel_type = 'department' and department_id is not null))
);
create index if not exists team_messages_workspace_created_idx
  on public.team_messages(workspace_id, created_at desc);
create index if not exists team_messages_department_created_idx
  on public.team_messages(department_id, created_at desc);

create or replace function public.company_role(target_workspace uuid)
returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select wm.company_role from public.workspace_members wm
  where wm.workspace_id = target_workspace and wm.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.can_view_department(target_workspace uuid, target_department uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace and wm.user_id = auth.uid()
      and (
        wm.company_role in ('founder','co_founder','manager')
        or wm.department_id = target_department
      )
  );
$$;

create or replace function public.is_company_founder(target_workspace uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace and wm.user_id = auth.uid()
      and wm.company_role in ('founder','co_founder')
  );
$$;

create or replace function public.create_department(target_workspace uuid, department_name text, department_description text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare new_id uuid;
begin
  if not public.is_company_founder(target_workspace) then
    raise exception 'Only the Founder or Co-founder can create departments';
  end if;
  if length(trim(coalesce(department_name,''))) < 2 then
    raise exception 'Enter a department name';
  end if;
  insert into public.departments(workspace_id,name,description,created_by)
  values(target_workspace,trim(department_name),nullif(trim(department_description),''),auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.assign_department_member(target_workspace uuid, target_user uuid, target_department uuid, target_role text default 'teammate')
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_company_founder(target_workspace) then
    raise exception 'Only the Founder or Co-founder can assign department members and leaders';
  end if;
  if target_role not in ('co_founder','manager','team_leader','assistant_team_leader','teammate') then
    raise exception 'Invalid company role';
  end if;
  if not exists(select 1 from public.workspace_members where workspace_id=target_workspace and user_id=target_user) then
    raise exception 'That person is not a member of this workspace';
  end if;
  if target_department is not null and not exists(select 1 from public.departments where id=target_department and workspace_id=target_workspace) then
    raise exception 'Department does not belong to this workspace';
  end if;
  if target_role in ('team_leader','assistant_team_leader') and target_department is null then
    raise exception 'A team leader must belong to a department';
  end if;
  update public.workspace_members
  set company_role=target_role, department_id=target_department
  where workspace_id=target_workspace and user_id=target_user;
end;
$$;

alter table public.departments enable row level security;
alter table public.department_reports enable row level security;
alter table public.team_messages enable row level security;

drop policy if exists "workspace members view departments" on public.departments;
create policy "workspace members view departments" on public.departments
for select using (public.is_workspace_member(workspace_id));
drop policy if exists "founders manage departments" on public.departments;
create policy "founders manage departments" on public.departments
for all using (public.is_company_founder(workspace_id))
with check (public.is_company_founder(workspace_id));

drop policy if exists "department members read reports" on public.department_reports;
create policy "department members read reports" on public.department_reports
for select using (
  public.is_workspace_member(workspace_id)
  and (
    public.company_role(workspace_id) in ('founder','co_founder','manager')
    or submitted_by = auth.uid()
    or public.company_role(workspace_id) = 'team_leader' and public.can_view_department(workspace_id,department_id)
  )
);
drop policy if exists "employees submit own reports" on public.department_reports;
create policy "employees submit own reports" on public.department_reports
for insert with check (
  public.is_workspace_member(workspace_id)
  and submitted_by = auth.uid()
  and status = 'pending'
  and reviewed_by is null
  and public.can_view_department(workspace_id,department_id)
);
drop policy if exists "managers review reports" on public.department_reports;
create policy "managers review reports" on public.department_reports
for update using (
  public.company_role(workspace_id) in ('founder','co_founder','manager')
) with check (
  public.company_role(workspace_id) in ('founder','co_founder','manager')
  and status in ('pending','approved','denied')
);

drop policy if exists "employees read global and own department chat" on public.team_messages;
create policy "employees read global and own department chat" on public.team_messages
for select using (
  public.is_workspace_member(workspace_id)
  and (
    channel_type = 'global'
    or public.can_view_department(workspace_id,department_id)
  )
);
drop policy if exists "employees send global and own department chat" on public.team_messages;
create policy "employees send global and own department chat" on public.team_messages
for insert with check (
  public.is_workspace_member(workspace_id)
  and sender_id = auth.uid()
  and (
    channel_type = 'global' and department_id is null
    or channel_type = 'department'
      and public.can_view_department(workspace_id,department_id)
      and exists(select 1 from public.departments d where d.id=department_id and d.workspace_id=workspace_id)
  )
);

revoke all on function public.company_role(uuid) from public, anon;
revoke all on function public.can_view_department(uuid,uuid) from public, anon;
revoke all on function public.is_company_founder(uuid) from public, anon;
revoke all on function public.create_department(uuid,text,text) from public, anon;
revoke all on function public.assign_department_member(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.company_role(uuid) to authenticated;
grant execute on function public.can_view_department(uuid,uuid) to authenticated;
grant execute on function public.is_company_founder(uuid) to authenticated;
grant execute on function public.create_department(uuid,text,text) to authenticated;
grant execute on function public.assign_department_member(uuid,uuid,uuid,text) to authenticated;

commit;
