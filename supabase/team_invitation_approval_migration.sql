-- LUMVIK LEADS: in-app team invitation approval workflow.
-- Run this AFTER founder_roles_invitations_migration.sql.
-- This migration does not grant membership when an invite link is opened.
-- It records a join request; an authorised workspace leader must approve it.

begin;

alter table public.workspace_invitations
  add column if not exists approval_status text not null default 'pending',
  add column if not exists requested_user_id uuid references auth.users(id) on delete set null,
  add column if not exists requested_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

alter table public.workspace_invitations
  drop constraint if exists workspace_invitations_approval_status_check;
alter table public.workspace_invitations
  add constraint workspace_invitations_approval_status_check
  check (approval_status in ('pending','approved','rejected'));

-- Preserve historical accepted invitations as approved.
update public.workspace_invitations
set approval_status = 'approved'
where accepted_at is not null and approval_status = 'pending';

create index if not exists workspace_invitations_join_requests_idx
  on public.workspace_invitations(workspace_id, approval_status, requested_at desc)
  where requested_user_id is not null;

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
  select wm.company_role, wm.department_id
    into caller_role, caller_department
  from public.workspace_members wm
  where wm.workspace_id = target_workspace and wm.user_id = auth.uid();

  if caller_role is null or caller_role not in
    ('founder','co_founder','manager','team_leader','assistant_team_leader') then
    raise exception 'Your role cannot view invitations';
  end if;

  return query
    select i.id, i.email, i.company_role, i.department_id, d.name,
      i.created_at, i.expires_at,
      case
        when i.revoked_at is not null then 'Revoked'
        when i.approval_status = 'approved' or i.accepted_at is not null then 'Approved'
        when i.approval_status = 'rejected' then 'Rejected'
        when i.expires_at <= now() then 'Expired'
        when i.requested_user_id is not null then 'Awaiting approval'
        else 'Pending'
      end,
      u.email::text,
      i.requested_at,
      i.rejection_reason
    from public.workspace_invitations i
    left join public.departments d on d.id = i.department_id
    left join auth.users u on u.id = i.requested_user_id
    where i.workspace_id = target_workspace
      and (
        caller_role in ('founder','co_founder','manager')
        or (i.department_id = caller_department and i.company_role = 'teammate')
      )
    order by
      case when i.requested_user_id is not null and i.approval_status = 'pending' then 0 else 1 end,
      i.created_at desc;
end;
$$;

drop function if exists public.accept_workspace_invitation(text);
create function public.accept_workspace_invitation(invite_token text)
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

  if not found then raise exception 'Invitation is invalid or no longer available'; end if;
  if invite_row.revoked_at is not null then raise exception 'This invitation was revoked'; end if;
  if invite_row.expires_at <= now() then raise exception 'This invitation has expired'; end if;
  if invite_row.email is not null and lower(invite_row.email) <> current_email then
    raise exception 'This invitation was sent to a different email address';
  end if;
  if not exists(select 1 from public.workspaces where id = invite_row.workspace_id) then
    raise exception 'The invited workspace is no longer available';
  end if;

  if invite_row.approval_status = 'rejected' then
    raise exception 'This join request was rejected. Ask the workspace owner for a new invitation';
  end if;

  if invite_row.approval_status = 'approved' or invite_row.accepted_at is not null then
    if exists(select 1 from public.workspace_members where workspace_id = invite_row.workspace_id and user_id = auth.uid()) then
      return invite_row.workspace_id;
    end if;
    raise exception 'This invitation has already been approved for another account';
  end if;

  if invite_row.requested_user_id is not null then
    if invite_row.requested_user_id = auth.uid() then
      return invite_row.workspace_id;
    end if;
    raise exception 'This invitation has already been used to request access';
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
  set requested_user_id = auth.uid(),
      requested_at = now(),
      approval_status = 'pending'
  where id = invite_row.id;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), auth.uid(), 'invitation_join_requested',
     jsonb_build_object('invitation_id', invite_row.id, 'role', invite_row.company_role));

  return invite_row.workspace_id;
end;
$$;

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
  if auth.uid() is null then raise exception 'Sign in before reviewing a join request'; end if;
  if decision not in ('approved','rejected') then raise exception 'Invalid review decision'; end if;
  if decision = 'rejected' and length(trim(coalesce(reason,''))) < 3 then
    raise exception 'Enter a rejection reason of at least 3 characters';
  end if;

  select * into invite_row
  from public.workspace_invitations
  where id = target_invitation
  for update;

  if not found then raise exception 'Invitation not found'; end if;
  if invite_row.requested_user_id is null or invite_row.approval_status <> 'pending' then
    raise exception 'This invitation has no pending join request';
  end if;
  if invite_row.revoked_at is not null or invite_row.expires_at <= now() then
    raise exception 'This invitation is revoked or expired';
  end if;

  select company_role, department_id into caller_role, caller_department
  from public.workspace_members
  where workspace_id = invite_row.workspace_id and user_id = auth.uid();

  if caller_role in ('founder','co_founder','manager') then
    null;
  elsif caller_role in ('team_leader','assistant_team_leader')
        and invite_row.company_role = 'teammate'
        and invite_row.department_id = caller_department then
    null;
  else
    raise exception 'Your role cannot review this join request';
  end if;

  if decision = 'approved' then
    insert into public.workspace_members(workspace_id,user_id,role,company_role,department_id)
    values(invite_row.workspace_id,invite_row.requested_user_id,invite_row.role,invite_row.company_role,invite_row.department_id)
    on conflict(workspace_id,user_id) do nothing;

    update public.workspace_invitations
    set approval_status = 'approved',
        accepted_at = coalesce(accepted_at,now()),
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = null
    where id = invite_row.id;
  else
    update public.workspace_invitations
    set approval_status = 'rejected',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = trim(reason)
    where id = invite_row.id;
  end if;

  insert into public.workspace_security_audit
    (workspace_id, actor_id, target_user_id, event_type, details)
  values
    (invite_row.workspace_id, auth.uid(), invite_row.requested_user_id,
     case when decision = 'approved' then 'invitation_join_approved' else 'invitation_join_rejected' end,
     jsonb_build_object('invitation_id', invite_row.id, 'decision', decision, 'reason', case when decision = 'rejected' then trim(reason) else null end));
end;
$$;

revoke all on function public.list_workspace_invitations(uuid) from public, anon;
revoke all on function public.accept_workspace_invitation(text) from public, anon;
revoke all on function public.review_workspace_invitation(uuid,text,text) from public, anon;
grant execute on function public.list_workspace_invitations(uuid) to authenticated;
grant execute on function public.accept_workspace_invitation(text) to authenticated;
grant execute on function public.review_workspace_invitation(uuid,text,text) to authenticated;

commit;
