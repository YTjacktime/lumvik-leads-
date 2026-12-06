-- LUMVIK LEADS: Gmail + WhatsApp Business integration storage
begin;

create table if not exists public.provider_integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('gmail','whatsapp')),
  connected boolean not null default false,
  encrypted_access_token text not null,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id, provider)
);

create table if not exists public.integration_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('gmail','whatsapp')),
  direction text not null check (direction in ('inbound','outbound')),
  contact_phone text,
  contact_name text,
  message_text text not null default '',
  provider_message_id text unique,
  status text not null default 'received',
  raw_payload jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists integration_messages_workspace_created_idx
  on public.integration_messages(workspace_id, created_at desc);
create index if not exists integration_messages_contact_idx
  on public.integration_messages(workspace_id, contact_phone, created_at desc);

alter table public.provider_integrations enable row level security;
alter table public.integration_messages enable row level security;

drop policy if exists "workspace members read integration messages" on public.integration_messages;
create policy "workspace members read integration messages"
  on public.integration_messages for select
  using (public.is_workspace_member(workspace_id));

-- Provider credentials are never readable or writable from the browser client.
-- Server routes use the Supabase service role only after verifying the user's session and membership.
drop policy if exists "workspace members read provider integrations" on public.provider_integrations;
drop policy if exists "workspace members manage provider integrations" on public.provider_integrations;

alter table public.lead_activities drop constraint if exists lead_activities_kind_check;
alter table public.lead_activities add constraint lead_activities_kind_check
  check (kind in ('note','status','created','updated','follow_up','message'));

commit;
