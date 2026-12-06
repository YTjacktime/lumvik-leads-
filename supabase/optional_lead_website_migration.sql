-- Add an optional website field to existing lead records.
-- Safe to run more than once in Supabase SQL Editor.
alter table public.leads
add column if not exists website text;
