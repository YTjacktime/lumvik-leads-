-- LUMVIK LEADS Phase 1 migration
-- Run this once in Supabase SQL Editor after the original schema.sql.

alter table public.leads drop constraint if exists leads_status_check;
alter table public.leads add constraint leads_status_check
  check (status in ('New','Contacted','Qualified','Proposal Sent','Negotiation','Won','Lost'));

create table if not exists public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null default 'note' check (kind in ('note','status','created','updated','follow_up')),
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists lead_activities_lead_created_idx
  on public.lead_activities(lead_id, created_at desc);

alter table public.lead_activities enable row level security;
drop policy if exists "members read lead activities" on public.lead_activities;
create policy "members read lead activities" on public.lead_activities
  for select using (public.is_workspace_member(workspace_id));
drop policy if exists "members add lead activities" on public.lead_activities;
create policy "members add lead activities" on public.lead_activities
  for insert with check (
    public.is_workspace_member(workspace_id)
    and actor_id = auth.uid()
    and exists (
      select 1 from public.leads l
      where l.id = lead_activities.lead_id
        and l.workspace_id = lead_activities.workspace_id
    )
  );

create table if not exists public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin','member')),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists workspace_invitations_workspace_idx
  on public.workspace_invitations(workspace_id, created_at desc);
alter table public.workspace_invitations enable row level security;
drop policy if exists "members view workspace invitations" on public.workspace_invitations;
create policy "members view workspace invitations" on public.workspace_invitations
  for select using (public.is_workspace_member(workspace_id));

create or replace function public.create_workspace_invitation(
  target_workspace uuid, target_email text, target_role text default 'member'
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare new_token uuid;
declare caller_role text;
begin
  select role into caller_role from public.workspace_members
  where workspace_id = target_workspace and user_id = auth.uid();
  if caller_role is null or caller_role not in ('owner','admin') then
    raise exception 'Only workspace owners and admins can invite members';
  end if;
  if target_role not in ('admin','member') then
    raise exception 'Invalid invitation role';
  end if;
  if target_email is null or position('@' in target_email) < 2 then
    raise exception 'Enter a valid email address';
  end if;
  insert into public.workspace_invitations(workspace_id,email,role,invited_by)
  values(target_workspace,lower(trim(target_email)),target_role,auth.uid())
  returning token into new_token;
  return new_token;
end;
$$;

create or replace function public.accept_workspace_invitation(invite_token uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare invite_row public.workspace_invitations%rowtype;
declare current_email text;
begin
  current_email := lower(coalesce(auth.jwt()->>'email',''));
  if auth.uid() is null or current_email = '' then
    raise exception 'Sign in before accepting an invitation';
  end if;
  select * into invite_row from public.workspace_invitations
  where token = invite_token and accepted_at is null
  for update;
  if not found then raise exception 'Invitation is invalid or already used'; end if;
  if lower(invite_row.email) <> current_email then
    raise exception 'This invitation was sent to a different email address';
  end if;
  insert into public.workspace_members(workspace_id,user_id,role)
  values(invite_row.workspace_id,auth.uid(),invite_row.role)
  on conflict(workspace_id,user_id) do nothing;
  update public.workspace_invitations set accepted_at = now() where id = invite_row.id;
  return invite_row.workspace_id;
end;
$$;

create or replace function public.list_workspace_members(target_workspace uuid)
returns table(user_id uuid, email text, role text, joined_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select wm.user_id, coalesce(u.email,''), wm.role, wm.created_at
  from public.workspace_members wm
  join auth.users u on u.id = wm.user_id
  where wm.workspace_id = target_workspace
    and public.is_workspace_member(target_workspace)
  order by case wm.role when 'owner' then 0 when 'admin' then 1 else 2 end, wm.created_at;
$$;

grant execute on function public.create_workspace_invitation(uuid,text,text) to authenticated;
grant execute on function public.accept_workspace_invitation(uuid) to authenticated;
grant execute on function public.list_workspace_members(uuid) to authenticated;
