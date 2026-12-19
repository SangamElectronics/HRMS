-- Sangam HRMS cloud record foundation. Run in Supabase SQL Editor.
-- This does not migrate IndexedDB data; do not use production data until adapter and import are tested.
create extension if not exists pgcrypto;

create table if not exists public.hrms_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  store_name text not null,
  record_id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hrms_audit (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  store_name text not null,
  record_id text,
  label text,
  old_value jsonb,
  new_value jsonb,
  reason text,
  created_at timestamptz not null default now()
);

-- If these tables were created manually earlier, inspect their columns and existing rows
-- before running this migration. These ADD COLUMN statements are safe for missing columns.
alter table public.hrms_records add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.hrms_records add column if not exists store_name text;
alter table public.hrms_records add column if not exists record_id text;
alter table public.hrms_records add column if not exists data jsonb not null default '{}'::jsonb;
alter table public.hrms_records add column if not exists created_at timestamptz not null default now();
alter table public.hrms_records add column if not exists updated_at timestamptz not null default now();

alter table public.hrms_audit add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.hrms_audit add column if not exists actor_id uuid references auth.users(id) on delete cascade;
alter table public.hrms_audit add column if not exists action text;
alter table public.hrms_audit add column if not exists store_name text;
alter table public.hrms_audit add column if not exists record_id text;
alter table public.hrms_audit add column if not exists label text;
alter table public.hrms_audit add column if not exists old_value jsonb;
alter table public.hrms_audit add column if not exists new_value jsonb;
alter table public.hrms_audit add column if not exists reason text;
alter table public.hrms_audit add column if not exists created_at timestamptz not null default now();

create index if not exists hrms_records_owner_store_idx on public.hrms_records(owner_id, store_name);
create unique index if not exists hrms_records_owner_store_record_uidx on public.hrms_records(owner_id, store_name, record_id);
create index if not exists hrms_audit_owner_created_idx on public.hrms_audit(owner_id, created_at desc);

alter table public.hrms_records enable row level security;
alter table public.hrms_audit enable row level security;

-- Remove the earlier fixed-UUID policies shown in the project setup screenshots.
drop policy if exists "Admin insert records" on public.hrms_records;
drop policy if exists "Admin read records" on public.hrms_records;
drop policy if exists "Admin update records" on public.hrms_records;
drop policy if exists "Admin delete records" on public.hrms_records;
drop policy if exists "Admin insert audit" on public.hrms_audit;
drop policy if exists "Admin read audit" on public.hrms_audit;

drop policy if exists "HRMS owner reads records" on public.hrms_records;
drop policy if exists "HRMS owner inserts records" on public.hrms_records;
drop policy if exists "HRMS owner updates records" on public.hrms_records;
drop policy if exists "HRMS owner reads audit" on public.hrms_audit;
drop policy if exists "HRMS owner inserts audit" on public.hrms_audit;

create policy "HRMS owner reads records" on public.hrms_records
for select to authenticated using (owner_id = auth.uid());
create policy "HRMS owner inserts records" on public.hrms_records
for insert to authenticated with check (owner_id = auth.uid());
create policy "HRMS owner updates records" on public.hrms_records
for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "HRMS owner reads audit" on public.hrms_audit
for select to authenticated using (owner_id = auth.uid());
create policy "HRMS owner inserts audit" on public.hrms_audit
for insert to authenticated with check (owner_id = auth.uid() and actor_id = auth.uid());

revoke all on public.hrms_records from anon;
revoke all on public.hrms_audit from anon;
grant select, insert, update on public.hrms_records to authenticated;
grant select, insert on public.hrms_audit to authenticated;
