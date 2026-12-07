-- LUMVIK LEADS: invitation approval workflow v2
-- Run this migration in Supabase SQL Editor after founder_roles_invitations_migration.sql.
-- Invitations are redeemed into a pending request. Workspace membership is created only after approval.

begin;

alter table public.workspace_invitations
  add column if not exists approval_status text not null default 'not_requested',
  add column if not exists requested_user_id uuid references auth.users(id) on delete set null,
  add column if not exists requested_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspace_invitations_approval_status_check'
      and conrelid = 'public.workspace_invitations'::regclass
  ) then
    alter table public.workspace_invitations
      add constraint workspace_invitations_approval_status_check
      check (approval_status in ('not_requested','pending','approved','rejected'));
  end if;
end $$;

create index if not exists workspace_invitations_pending_approval_idx
  on public.workspace_invitations(workspace_id, requested_at desc)
  where approval_status = 'pending';

-- Redeeming the secure invitation link creates a request, not membership.
-- Re-opening the same link from the same account is safe and idempotent.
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
  if auth.uid() is null then
    raise exception 'Sign in before accepting an invitation';
  end if;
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

  if not found then
    raise exception 'Invitation is invalid or no longer available';
  end if;
  if invite_row.revoked_at is not null then raise exception 'This invitation was revoked'; end if;
  if invite_row.expires_at <= now() then raise exception 'This invitation has expired'; end if;
  if invite_row.email is not null and lower(invite_row.email) <> current_email then
    raise exception 'This invitation was sent to a different email address';
  end if;
  if not exists(select 1 from public.workspaces where id = invite_row.workspace_id) then
    raise exception 'The invited workspace is no longer available';
  end if;

  if exists (
    select 1 from public.workspace_members
    where workspace_id = invite_row.workspace_id and user_id = auth.uid()
  ) then
    update public.workspace_invitations
    set accepted_at = coalesce(accepted_at, now()),
        approval_status = 'approved',
        requested_user_id = auth.uid(),
        requested_at = coalesce(requested_at, now()),
        reviewed_at = coalesce(reviewed_at, now())
    where id = invite_row.id;
    return invite_row.workspace_id;
  end if;

  if invite_row.approval_status = 'pending'
     and invite_row.requested_user_id = auth.uid() then
    return invite_row.workspace_id;
  end if;
  if invite_row.approval_status = 'approved' then
    return invite_row.workspace_id;
  end if;
  if invite_row.approval_status = 'rejected' then
    raise exception 'Your join request was declined. Ask the workspace owner for a new invitation';
  end if;
  if invite_row.accepted_at is not null
     and invite_row.requested_user_id is distinct from auth.uid() then
    raise exception 'This invitation has already been used';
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

  update public.workspace_invitations
  set accepted_at = now(),
      approval_status = 'pending',
      requested_user_id = auth.uid(),
      requested_at = now(),
      reviewed_by = null,
      reviewed_at = null,
      rejection_reason = null
  where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), auth.uid(), 'invitation_join_requested',
     jsonb_build_object('invitation_id', invite_row.id, 'role', invite_row.company_role));

  return invite_row.workspace_id;
end;
$$;

-- Leadership can review requests; department leaders can only review teammate requests
-- for their own department.
create or replace function public.review_workspace_invitation(
  target_invitation uuid,
  decision text,
  reason text default null
)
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
  if auth.uid() is null then raise exception 'Sign in before reviewing requests'; end if;
  if decision not in ('approved','rejected') then raise exception 'Choose approve or reject'; end if;
  if decision = 'rejected' and length(trim(coalesce(reason,''))) < 3 then
    raise exception 'Add a short reason before rejecting this request';
  end if;

  select * into invite_row
  from public.workspace_invitations
  where id = target_invitation
  for update;

  if not found then raise exception 'Invitation request not found'; end if;
  if invite_row.approval_status <> 'pending' or invite_row.requested_user_id is null then
    raise exception 'This request is no longer waiting for approval';
  end if;

  select company_role, department_id into caller_role, caller_department
  from public.workspace_members
  where workspace_id = invite_row.workspace_id and user_id = auth.uid();

  if invite_row.company_role in ('co_founder','manager') and caller_role not in ('founder','co_founder') then
    raise exception 'Only the Founder or Co-founder can approve this leadership role';
  end if;

  if caller_role in ('founder','co_founder','manager') then
    null;
  elsif caller_role in ('team_leader','assistant_team_leader')
        and invite_row.department_id = caller_department
        and invite_row.company_role = 'teammate' then
    null;
  else
    raise exception 'Your role cannot review this join request';
  end if;

  if decision = 'approved' then
    insert into public.workspace_members(workspace_id,user_id,role,company_role,department_id)
    values(invite_row.workspace_id,invite_row.requested_user_id,invite_row.role,invite_row.company_role,invite_row.department_id)
    on conflict(workspace_id,user_id) do nothing;
  end if;

  update public.workspace_invitations
  set approval_status = decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = case when decision = 'rejected' then nullif(trim(reason),'') else null end
  where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), invite_row.requested_user_id,
     case when decision = 'approved' then 'invitation_approved' else 'invitation_rejected' end,
     jsonb_build_object('invitation_id', invite_row.id, 'role', invite_row.company_role,
                        'department_id', invite_row.department_id,
                        'reason', case when decision = 'rejected' then nullif(trim(reason),'') else null end));
end;
$$;

-- Return pending approvals as a distinct status and include the requester's email.
-- Drop first because PostgreSQL cannot change a table-returning function's OUT columns via CREATE OR REPLACE.
drop function if exists public.list_workspace_invitations(uuid);
create function public.list_workspace_invitations(target_workspace uuid)
returns table(
  id uuid,
  email text,
  company_role text,
  department_id uuid,
  department_name text,
  created_at timestamptz,
  expires_at timestamptz,
  status text,
  requested_email text,
  requested_at timestamptz,
  rejection_reason text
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
      case
        when i.revoked_at is not null then 'Revoked'
        when i.approval_status = 'pending' then 'Awaiting approval'
        when i.approval_status = 'approved' then 'Approved'
        when i.approval_status = 'rejected' then 'Rejected'
        when i.expires_at <= now() then 'Expired'
        else 'Pending'
      end,
      coalesce(u.email,''),
      i.requested_at,
      i.rejection_reason
    from public.workspace_invitations i
    left join public.departments d on d.id = i.department_id
    left join auth.users u on u.id = i.requested_user_id
    where i.workspace_id = target_workspace
      and (caller_role in ('founder','co_founder','manager')
           or i.department_id = caller_department)
    order by i.created_at desc;
end;
$$;

-- Leadership may revoke a link while it is pending, including after redemption
-- if it is still awaiting approval.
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

  if invite_row.revoked_at is not null
     or invite_row.approval_status in ('approved','rejected')
     or invite_row.expires_at <= now() then
    raise exception 'Only pending invitations or join requests can be revoked';
  end if;

  update public.workspace_invitations
  set revoked_at = now(), approval_status = 'rejected',
      rejection_reason = 'Invitation revoked by workspace leadership'
  where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), invite_row.requested_user_id,
     'invitation_revoked', jsonb_build_object('invitation_id', invite_row.id));
end;
$$;

-- Remove workspace access without exposing direct DELETE privileges to clients.
create or replace function public.remove_workspace_member(target_workspace uuid,target_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $
declare
  caller_role text;
  target_role text;
  target_department uuid;
  owner_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in before removing a teammate'; end if;
  if target_user = auth.uid() then raise exception 'You cannot remove your own workspace access'; end if;

  select w.owner_id into owner_id from public.workspaces w where w.id = target_workspace;
  if owner_id is null then raise exception 'Workspace not found'; end if;
  if owner_id = target_user then raise exception 'The workspace owner cannot be removed'; end if;

  select company_role into caller_role
  from public.workspace_members
  where workspace_id = target_workspace and user_id = auth.uid();

  select company_role, department_id into target_role, target_department
  from public.workspace_members
  where workspace_id = target_workspace and user_id = target_user
  for update;

  if target_role is null then raise exception 'Workspace member not found'; end if;
  if target_role = 'founder' then raise exception 'Founder access is protected'; end if;

  if caller_role = 'founder' then
    null;
  elsif caller_role = 'co_founder' and target_role not in ('founder','co_founder') then
    null;
  elsif caller_role = 'manager' and target_role in ('team_leader','assistant_team_leader','teammate') then
    null;
  elsif caller_role in ('team_leader','assistant_team_leader')
        and target_role = 'teammate'
        and exists (
          select 1 from public.workspace_members caller
          where caller.workspace_id = target_workspace
            and caller.user_id = auth.uid()
            and caller.department_id = target_department
        ) then
    null;
  else
    raise exception 'Your role cannot remove this workspace member';
  end if;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (target_workspace, auth.uid(), target_user, 'workspace_member_removed',
     jsonb_build_object('removed_role', target_role, 'department_id', target_department));

  delete from public.workspace_members
  where workspace_id = target_workspace and user_id = target_user;
end;
$;

revoke all on function public.accept_workspace_invitation(text) from public, anon;
revoke all on function public.review_workspace_invitation(uuid,text,text) from public, anon;
revoke all on function public.list_workspace_invitations(uuid) from public, anon;
revoke all on function public.revoke_workspace_invitation(uuid) from public, anon;
revoke all on function public.remove_workspace_member(uuid,uuid) from public, anon;

grant execute on function public.accept_workspace_invitation(text) to authenticated;
grant execute on function public.review_workspace_invitation(uuid,text,text) to authenticated;
grant execute on function public.list_workspace_invitations(uuid) to authenticated;
grant execute on function public.revoke_workspace_invitation(uuid) to authenticated;
grant execute on function public.remove_workspace_member(uuid,uuid) to authenticated;

commit;
