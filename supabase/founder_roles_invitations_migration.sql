-- LUMVIK LEADS founder recovery, protected roles, and secure invitations.
-- Run once in Supabase SQL Editor after the existing schema and hierarchy migrations.
-- This migration preserves workspace, membership, and CRM data.

begin;

create table if not exists public.workspace_security_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists workspace_security_audit_workspace_created_idx
  on public.workspace_security_audit(workspace_id, created_at desc);
alter table public.workspace_security_audit enable row level security;

-- Existing invite UUIDs are hashed before the plaintext token column is removed.
alter table public.workspace_invitations
  add column if not exists token_hash text,
  add column if not exists company_role text not null default 'teammate',
  add column if not exists department_id uuid,
  add column if not exists revoked_at timestamptz;

alter table public.workspace_invitations
  add column if not exists expires_at timestamptz not null default (now() + interval '7 days');

update public.workspace_invitations
set token_hash = encode(digest(token::text, 'sha256'), 'hex')
where token_hash is null;

update public.workspace_invitations
set company_role = case when role = 'admin' then 'manager' else 'teammate' end
where company_role = 'teammate' and role = 'admin';

alter table public.workspace_invitations alter column email drop not null;
alter table public.workspace_invitations alter column token_hash set not null;
alter table public.workspace_invitations
  add constraint workspace_invitations_company_role_check
  check (company_role in ('co_founder','manager','team_leader','assistant_team_leader','teammate'));
alter table public.workspace_invitations
  add constraint workspace_invitations_department_fk
  foreign key (department_id) references public.departments(id) on delete set null;

drop index if exists public.workspace_invitations_token_active_idx;
alter table public.workspace_invitations drop column token;
create unique index if not exists workspace_invitations_token_hash_uidx
  on public.workspace_invitations(token_hash);
create index if not exists workspace_invitations_active_idx
  on public.workspace_invitations(workspace_id, expires_at)
  where accepted_at is null and revoked_at is null;

-- No authenticated client can modify membership roles directly.
revoke update, delete on public.workspace_members from public, anon, authenticated;
revoke all on public.workspace_invitations from public, anon, authenticated;
revoke all on public.workspace_security_audit from public, anon, authenticated;

create or replace function public.recover_original_founder()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  account_email text;
  workspace_count integer;
  original_workspace uuid;
  previous_role text;
begin
  if caller_id is null then
    raise exception 'Sign in to recover Founder access';
  end if;

  select lower(u.email) into account_email
  from auth.users u
  where u.id = caller_id
    and u.email_confirmed_at is not null;

  if account_email is distinct from 'madhujana2009@gmail.com'
     or lower(coalesce(auth.jwt()->>'email','')) is distinct from 'madhujana2009@gmail.com' then
    raise exception 'This account is not eligible for Founder recovery';
  end if;

  select count(*), min(w.id::text)::uuid
    into workspace_count, original_workspace
  from public.workspaces w
  join public.workspace_members wm
    on wm.workspace_id = w.id and wm.user_id = caller_id
  where w.owner_id = caller_id;

  if workspace_count <> 1 or original_workspace is null then
    raise exception 'No single existing owned workspace membership was found; no changes were made';
  end if;

  select company_role into previous_role
  from public.workspace_members
  where workspace_id = original_workspace and user_id = caller_id
  for update;

  if previous_role is null then
    raise exception 'Existing workspace membership was not found; no changes were made';
  end if;

  update public.workspace_members
  set company_role = 'founder', department_id = null
  where workspace_id = original_workspace
    and user_id = caller_id
    and company_role <> 'founder';

  if previous_role <> 'founder' then
    insert into public.workspace_security_audit
      (workspace_id, actor_id, target_user_id, event_type, details)
    values
      (original_workspace, caller_id, caller_id, 'founder_recovery',
       jsonb_build_object('previous_role', previous_role, 'role', 'founder'));
  end if;

  return original_workspace;
end;
$$;

create or replace function public.assign_department_member(
  target_workspace uuid,
  target_user uuid,
  target_department uuid,
  target_role text default 'teammate'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role text;
  target_current_role text;
  target_department_workspace uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before changing a role';
  end if;

  select company_role into caller_role
  from public.workspace_members
  where workspace_id = target_workspace and user_id = auth.uid();

  if caller_role is null or caller_role not in ('founder','co_founder') then
    raise exception 'Only the Founder or Co-founder can assign company roles';
  end if;

  if target_role not in ('co_founder','manager','team_leader','assistant_team_leader','teammate') then
    raise exception 'Invalid company role';
  end if;

  select company_role into target_current_role
  from public.workspace_members
  where workspace_id = target_workspace and user_id = target_user
  for update;

  if target_current_role is null then
    raise exception 'That person is not a member of this workspace';
  end if;

  if target_current_role = 'founder' then
    raise exception 'Founder ownership cannot be changed through ordinary role assignment';
  end if;

  if target_user = auth.uid()
     and target_current_role in ('founder','co_founder')
     and target_role <> target_current_role then
    raise exception 'Founder and Co-founder roles cannot demote themselves';
  end if;

  if target_current_role = 'co_founder' and caller_role <> 'founder' then
    raise exception 'Only the Founder can change a Co-founder role';
  end if;

  if target_role = 'co_founder' and caller_role <> 'founder' then
    raise exception 'Only the Founder can appoint a Co-founder';
  end if;

  if target_department is not null then
    select workspace_id into target_department_workspace
    from public.departments where id = target_department;
    if target_department_workspace is distinct from target_workspace then
      raise exception 'Department does not belong to this workspace';
    end if;
  end if;

  if target_role in ('team_leader','assistant_team_leader') and target_department is null then
    raise exception 'A team leader must belong to a department';
  end if;

  update public.workspace_members
  set company_role = target_role, department_id = target_department
  where workspace_id = target_workspace and user_id = target_user;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (target_workspace, auth.uid(), target_user, 'role_changed',
     jsonb_build_object('from', target_current_role, 'to', target_role, 'department_id', target_department));
end;
$$;

create or replace function public.can_manage_workspace_invitations(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.user_id = auth.uid()
      and wm.company_role in ('founder','co_founder','manager','team_leader','assistant_team_leader')
  );
$$;

drop policy if exists "members view workspace invitations" on public.workspace_invitations;
drop policy if exists "workspace admins view invitations" on public.workspace_invitations;
drop policy if exists "workspace leadership view invitations" on public.workspace_invitations;
create policy "workspace leadership view invitations"
on public.workspace_invitations for select
using (public.can_manage_workspace_invitations(workspace_id));

drop function if exists public.create_workspace_invitation(uuid,text,text);
drop function if exists public.accept_workspace_invitation(uuid);

create or replace function public.create_workspace_invitation(
  target_workspace uuid,
  target_email text default null,
  target_role text default 'teammate',
  target_department uuid default null,
  expiry_days integer default 7
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role text;
  new_token text := encode(gen_random_bytes(32), 'hex');
  legacy_role text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before creating an invitation';
  end if;

  select company_role into caller_role
  from public.workspace_members
  where workspace_id = target_workspace and user_id = auth.uid();

  if caller_role is null or caller_role not in ('founder','co_founder','manager','team_leader','assistant_team_leader') then
    raise exception 'Your role cannot create invitations';
  end if;

  if target_role not in ('co_founder','manager','team_leader','assistant_team_leader','teammate') then
    raise exception 'Founder access cannot be granted by invitation';
  end if;

  if target_role in ('co_founder','manager') and caller_role not in ('founder','co_founder') then
    raise exception 'Only the Founder or Co-founder can invite Co-founders or Managers';
  end if;

  if caller_role in ('team_leader','assistant_team_leader') then
    if target_role <> 'teammate' then
      raise exception 'Department leaders may invite Teammates only';
    end if;
    if target_department is null or not exists (
      select 1 from public.workspace_members
      where workspace_id = target_workspace and user_id = auth.uid()
        and department_id = target_department
    ) then
      raise exception 'Choose your own department for this invitation';
    end if;
  end if;

  if target_email is not null and position('@' in trim(target_email)) < 2 then
    raise exception 'Enter a valid email address or leave it blank';
  end if;

  if expiry_days is null or expiry_days < 1 or expiry_days > 90 then
    raise exception 'Invitation expiry must be between 1 and 90 days';
  end if;

  if target_department is not null and not exists (
    select 1 from public.departments
    where id = target_department and workspace_id = target_workspace
  ) then
    raise exception 'Department does not belong to this workspace';
  end if;

  if target_role in ('team_leader','assistant_team_leader') and target_department is null then
    raise exception 'Choose a department for this leadership invitation';
  end if;

  legacy_role := case when target_role in ('co_founder','manager') then 'admin' else 'member' end;

  insert into public.workspace_invitations
    (workspace_id, email, role, company_role, department_id, token_hash, invited_by, expires_at)
  values
    (target_workspace, nullif(lower(trim(target_email)), ''), legacy_role, target_role,
     target_department, encode(digest(new_token, 'sha256'), 'hex'), auth.uid(),
     now() + make_interval(days => expiry_days));

  insert into public.workspace_security_audit
    (workspace_id, actor_id, event_type, details)
  values
    (target_workspace, auth.uid(), 'invitation_created',
     jsonb_build_object('role', target_role, 'department_id', target_department, 'email_restricted', target_email is not null, 'expires_at', now() + make_interval(days => expiry_days)));

  return new_token;
end;
$$;

create or replace function public.list_workspace_invitations(target_workspace uuid)
returns table(
  id uuid, email text, company_role text, department_id uuid,
  department_name text, created_at timestamptz, expires_at timestamptz, status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role text;
  caller_department uuid;
begin
  select wm.company_role, wm.department_id into caller_role, caller_department
  from public.workspace_members wm
  where wm.workspace_id = target_workspace and wm.user_id = auth.uid();

  if caller_role is null or caller_role not in ('founder','co_founder','manager','team_leader','assistant_team_leader') then
    raise exception 'Your role cannot view invitations';
  end if;

  return query
    select i.id, i.email, i.company_role, i.department_id, d.name,
      i.created_at, i.expires_at,
      case when i.revoked_at is not null then 'Revoked'
           when i.accepted_at is not null then 'Accepted'
           when i.expires_at <= now() then 'Expired'
           else 'Pending' end
    from public.workspace_invitations i
    left join public.departments d on d.id = i.department_id
    where i.workspace_id = target_workspace
      and (caller_role in ('founder','co_founder','manager')
           or i.department_id = caller_department)
    order by i.created_at desc;
end;
$$;

create or replace function public.revoke_workspace_invitation(target_invitation uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invite_row public.workspace_invitations%rowtype;
  caller_role text;
  caller_department uuid;
begin
  select * into invite_row
  from public.workspace_invitations
  where id = target_invitation
  for update;

  if not found then raise exception 'Invitation not found'; end if;

  select wm.company_role, wm.department_id into caller_role, caller_department
  from public.workspace_members wm
  where wm.workspace_id = invite_row.workspace_id and wm.user_id = auth.uid();

  if caller_role in ('founder','co_founder','manager') then
    null;
  elsif caller_role in ('team_leader','assistant_team_leader')
        and invite_row.department_id = caller_department
        and invite_row.company_role = 'teammate' then
    null;
  else
    raise exception 'Your role cannot revoke this invitation';
  end if;

  if invite_row.accepted_at is not null or invite_row.revoked_at is not null or invite_row.expires_at <= now() then
    raise exception 'Only pending invitations can be revoked';
  end if;

  update public.workspace_invitations set revoked_at = now() where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), 'invitation_revoked',
     jsonb_build_object('invitation_id', invite_row.id, 'role', invite_row.company_role));
end;
$$;

create or replace function public.accept_workspace_invitation(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invite_row public.workspace_invitations%rowtype;
  current_email text;
  issuer_role text;
  issuer_department uuid;
begin
  if auth.uid() is null then raise exception 'Sign in before accepting an invitation'; end if;
  if invite_token is null or invite_token !~ '^([0-9a-fA-F]{64}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$' then
    raise exception 'Invitation link is invalid';
  end if;

  select lower(u.email) into current_email
  from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;

  if current_email is null then
    raise exception 'Confirm your account email before accepting an invitation';
  end if;

  select * into invite_row
  from public.workspace_invitations
  where token_hash = encode(digest(invite_token, 'sha256'), 'hex')
  for update;

  if not found then raise exception 'Invitation is invalid or already used'; end if;
  if invite_row.revoked_at is not null then raise exception 'This invitation was revoked'; end if;
  if invite_row.accepted_at is not null then raise exception 'This invitation was already used'; end if;
  if invite_row.expires_at <= now() then raise exception 'This invitation has expired'; end if;
  if invite_row.email is not null and lower(invite_row.email) <> current_email then
    raise exception 'This invitation was sent to a different email address';
  end if;

  if not exists(select 1 from public.workspaces where id = invite_row.workspace_id) then
    raise exception 'The invited workspace is no longer available';
  end if;

  select company_role, department_id into issuer_role, issuer_department
  from public.workspace_members
  where workspace_id = invite_row.workspace_id and user_id = invite_row.invited_by;

  if issuer_role is null then
    raise exception 'The invitation issuer is no longer a workspace member';
  end if;
  if invite_row.company_role in ('co_founder','manager')
     and issuer_role not in ('founder','co_founder') then
    raise exception 'The invitation issuer is no longer allowed to grant this role';
  end if;
  if issuer_role in ('team_leader','assistant_team_leader')
     and (invite_row.company_role <> 'teammate' or invite_row.department_id is distinct from issuer_department) then
    raise exception 'The invitation issuer is no longer allowed to invite to this department';
  end if;
  if issuer_role not in ('founder','co_founder','manager','team_leader','assistant_team_leader') then
    raise exception 'The invitation issuer no longer has invitation permissions';
  end if;

  insert into public.workspace_members(workspace_id,user_id,role,company_role,department_id)
  values(invite_row.workspace_id,auth.uid(),invite_row.role,invite_row.company_role,invite_row.department_id)
  on conflict(workspace_id,user_id) do nothing;

  update public.workspace_invitations set accepted_at = now() where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), auth.uid(), 'invitation_accepted',
     jsonb_build_object('invitation_id', invite_row.id, 'role', invite_row.company_role));

  return invite_row.workspace_id;
end;
$$;

revoke all on function public.recover_original_founder() from public, anon;
revoke all on function public.assign_department_member(uuid,uuid,uuid,text) from public, anon;
revoke all on function public.can_manage_workspace_invitations(uuid) from public, anon;
revoke all on function public.create_workspace_invitation(uuid,text,text,uuid,integer) from public, anon;
revoke all on function public.list_workspace_invitations(uuid) from public, anon;
revoke all on function public.revoke_workspace_invitation(uuid) from public, anon;
revoke all on function public.accept_workspace_invitation(text) from public, anon;
grant execute on function public.recover_original_founder() to authenticated;
grant execute on function public.assign_department_member(uuid,uuid,uuid,text) to authenticated;
grant execute on function public.can_manage_workspace_invitations(uuid) to authenticated;
grant execute on function public.create_workspace_invitation(uuid,text,text,uuid,integer) to authenticated;
grant execute on function public.list_workspace_invitations(uuid) to authenticated;
grant execute on function public.revoke_workspace_invitation(uuid) to authenticated;
grant execute on function public.accept_workspace_invitation(text) to authenticated;

commit;
