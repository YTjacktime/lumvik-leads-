-- LUMVIK LEADS: required display names and a rolling 14-day name-change limit
begin;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (display_name ~ '^[[:alpha:]]{2,32}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profile_name_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  old_name text not null,
  new_name text not null,
  changed_at timestamptz not null default now()
);
create index if not exists profile_name_changes_user_time_idx
  on public.profile_name_changes(user_id, changed_at desc);

alter table public.user_profiles enable row level security;
alter table public.profile_name_changes enable row level security;

drop policy if exists "Users can read their own profile" on public.user_profiles;
create policy "Users can read their own profile"
  on public.user_profiles for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can read their own name change history" on public.profile_name_changes;
create policy "Users can read their own name change history"
  on public.profile_name_changes for select to authenticated
  using (user_id = auth.uid());

create or replace function public.get_my_display_name_status()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare used_changes integer;
begin
  if auth.uid() is null then raise exception 'You must be signed in'; end if;
  select count(*)::integer into used_changes
  from public.profile_name_changes
  where user_id = auth.uid()
    and changed_at > now() - interval '14 days';
  return jsonb_build_object('changes_remaining', greatest(0, 2 - used_changes));
end;
$$;

create or replace function public.set_my_display_name(new_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  existing_name text;
  used_changes integer;
begin
  if auth.uid() is null then raise exception 'You must be signed in'; end if;
  if new_display_name is null or new_display_name !~ '^[[:alpha:]]{2,32}$' then
    raise exception 'Use 2–32 letters only. Spaces, periods, symbols and emoji are not allowed.';
  end if;

  select display_name into existing_name
  from public.user_profiles
  where user_id = auth.uid()
  for update;

  if not found then
    insert into public.user_profiles(user_id, display_name)
    values(auth.uid(), new_display_name);
  elsif existing_name <> new_display_name then
    select count(*)::integer into used_changes
    from public.profile_name_changes
    where user_id = auth.uid()
      and changed_at > now() - interval '14 days';
    if used_changes >= 2 then
      raise exception 'You have used both name changes. You can change your name again when one of the previous changes is more than 14 days old.';
    end if;

    insert into public.profile_name_changes(user_id, old_name, new_name)
    values(auth.uid(), existing_name, new_display_name);

    update public.user_profiles
    set display_name = new_display_name, updated_at = now()
    where user_id = auth.uid();
  end if;

  select count(*)::integer into used_changes
  from public.profile_name_changes
  where user_id = auth.uid()
    and changed_at > now() - interval '14 days';

  return jsonb_build_object(
    'display_name', (select display_name from public.user_profiles where user_id = auth.uid()),
    'changes_remaining', greatest(0, 2 - used_changes)
  );
end;
$$;

revoke all on function public.get_my_display_name_status() from public, anon;
revoke all on function public.set_my_display_name(text) from public, anon;
grant execute on function public.get_my_display_name_status() to authenticated;
grant execute on function public.set_my_display_name(text) to authenticated;

commit;
