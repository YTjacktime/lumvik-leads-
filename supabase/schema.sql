-- LUMVIK LEADS: initial multi-tenant schema
create extension if not exists pgcrypto;
create table if not exists public.workspaces (
 id uuid primary key default gen_random_uuid(), name text not null, owner_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
create table if not exists public.workspace_members (
 workspace_id uuid not null references public.workspaces(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, role text not null default 'member' check (role in ('owner','admin','member')), created_at timestamptz not null default now(), primary key(workspace_id,user_id)
);
create table if not exists public.leads (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade, name text not null, company text, email text, phone text, website text, source text not null default 'Manual', status text not null default 'New' check(status in ('New','Contacted','Qualified','Won','Lost')), estimated_value numeric(12,2) not null default 0, notes text, created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.follow_ups (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade, lead_id uuid not null references public.leads(id) on delete cascade, title text not null, due_at timestamptz not null, completed_at timestamptz, assigned_to uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists leads_workspace_created_idx on public.leads(workspace_id,created_at desc);
create index if not exists leads_workspace_status_idx on public.leads(workspace_id,status);
create index if not exists follow_ups_workspace_due_idx on public.follow_ups(workspace_id,due_at);
create or replace function public.is_workspace_member(target_workspace uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.workspace_members where workspace_id=target_workspace and user_id=auth.uid()); $$;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.leads enable row level security;
alter table public.follow_ups enable row level security;
drop policy if exists "workspace members can read workspaces" on public.workspaces;
create policy "workspace members can read workspaces" on public.workspaces for select using (public.is_workspace_member(id) or owner_id=auth.uid());
drop policy if exists "owners create workspaces" on public.workspaces;
create policy "owners create workspaces" on public.workspaces for insert with check(owner_id=auth.uid());
drop policy if exists "members read membership" on public.workspace_members;
create policy "members read membership" on public.workspace_members for select using (user_id=auth.uid() or public.is_workspace_member(workspace_id));
drop policy if exists "owners add themselves" on public.workspace_members;
create policy "owners add themselves" on public.workspace_members for insert with check(user_id=auth.uid() and exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=auth.uid()));
drop policy if exists "members manage leads" on public.leads;
create policy "members manage leads" on public.leads for all using(public.is_workspace_member(workspace_id)) with check(public.is_workspace_member(workspace_id));
drop policy if exists "members manage follow ups" on public.follow_ups;
create policy "members manage follow ups" on public.follow_ups for all using(public.is_workspace_member(workspace_id)) with check(public.is_workspace_member(workspace_id));
