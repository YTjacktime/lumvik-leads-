-- LUMVIK LEADS: approval-based department lead transfers
begin;

create table if not exists public.department_lead_transfers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  source_department_id uuid not null references public.departments(id) on delete restrict,
  target_department_id uuid not null references public.departments(id) on delete restrict,
  requested_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (source_department_id <> target_department_id)
);
create index if not exists department_lead_transfers_workspace_status_idx
  on public.department_lead_transfers(workspace_id,status,created_at desc);
create unique index if not exists one_pending_transfer_per_lead
  on public.department_lead_transfers(lead_id) where status='pending';

alter table public.department_lead_transfers enable row level security;
drop policy if exists "department leaders and management read lead transfers" on public.department_lead_transfers;
create policy "department leaders and management read lead transfers"
on public.department_lead_transfers for select
using (
  public.is_workspace_member(workspace_id)
  and (
    public.company_role(workspace_id) in ('founder','co_founder','manager')
    or public.can_view_department(workspace_id,source_department_id)
    or public.can_view_department(workspace_id,target_department_id)
  )
);

create or replace function public.request_department_lead_transfer(
  target_workspace uuid,target_lead uuid,target_department uuid,request_note text default null
) returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  source_department uuid;
  requester_department uuid;
  requester_role text;
  new_request uuid;
begin
  select company_role,department_id into requester_role,requester_department
  from public.workspace_members
  where workspace_id=target_workspace and user_id=auth.uid();
  if requester_role not in ('team_leader','assistant_team_leader') or requester_department is null then
    raise exception 'Only a Team Leader or Assistant Team Leader can request a lead transfer';
  end if;
  select department_id into source_department
  from public.leads where id=target_lead and workspace_id=target_workspace for update;
  if source_department is null or source_department<>requester_department then
    raise exception 'You can only request transfers for leads in your own department';
  end if;
  if not exists(select 1 from public.departments where id=target_department and workspace_id=target_workspace) then
    raise exception 'Destination department does not belong to this workspace';
  end if;
  if not exists(select 1 from public.workspace_members where workspace_id=target_workspace and department_id=target_department and company_role='team_leader') then
    raise exception 'The destination department must have a Team Leader assigned before it can receive leads';
  end if;
  insert into public.department_lead_transfers(workspace_id,lead_id,source_department_id,target_department_id,requested_by,decision_note)
  values(target_workspace,target_lead,source_department,target_department,auth.uid(),nullif(trim(request_note),''))
  returning id into new_request;
  return new_request;
end;
$$;

create or replace function public.decide_department_lead_transfer(target_transfer uuid,decision text)
returns void
language plpgsql security definer set search_path=public,pg_temp
as $$
declare
  transfer_row public.department_lead_transfers%rowtype;
  receiving_leader uuid;
begin
  if decision not in ('accepted','declined') then raise exception 'Choose accept or decline'; end if;
  select * into transfer_row from public.department_lead_transfers where id=target_transfer for update;
  if transfer_row.id is null then raise exception 'Transfer request not found'; end if;
  if transfer_row.status<>'pending' then raise exception 'This transfer request has already been processed'; end if;
  select user_id into receiving_leader from public.workspace_members
  where workspace_id=transfer_row.workspace_id and department_id=transfer_row.target_department_id and company_role='team_leader'
  limit 1;
  if receiving_leader is null or receiving_leader<>auth.uid() then
    raise exception 'Only the receiving department Team Leader can accept or decline this transfer';
  end if;
  if decision='accepted' then
    update public.leads set department_id=transfer_row.target_department_id,assigned_to=receiving_leader
    where id=transfer_row.lead_id and workspace_id=transfer_row.workspace_id and department_id=transfer_row.source_department_id;
    if not found then raise exception 'Lead is no longer in the source department'; end if;
  end if;
  update public.department_lead_transfers set status=decision,reviewed_by=auth.uid(),reviewed_at=now()
  where id=target_transfer;
  insert into public.lead_activities(workspace_id,lead_id,actor_id,kind,body)
  values(transfer_row.workspace_id,transfer_row.lead_id,auth.uid(),'department_transfer',
    case when decision='accepted' then 'Lead transfer accepted and moved to receiving department.' else 'Department lead transfer request declined.' end);
end;
$$;

revoke all on function public.request_department_lead_transfer(uuid,uuid,uuid,text) from public,anon;
revoke all on function public.decide_department_lead_transfer(uuid,text) from public,anon;
grant execute on function public.request_department_lead_transfer(uuid,uuid,uuid,text) to authenticated;
grant execute on function public.decide_department_lead_transfer(uuid,text) to authenticated;

commit;
