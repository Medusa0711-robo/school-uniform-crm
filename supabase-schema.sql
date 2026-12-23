-- Run this in Supabase Dashboard > SQL Editor.
-- Initial schema for Fieldnotes CRM. Apply this in Supabase SQL Editor.
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  client_type text not null default 'School',
  district text not null,
  beat text not null default '',
  students integer,
  type text not null default '',
  contact text not null default '',
  phone text not null default '',
  email text not null default '',
  supplier text not null default '',
  renewal text not null default '',
  status text not null default 'New lead',
  follow text not null default '—',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  school_id uuid references public.schools(id) on delete set null,
  school text not null,
  client_type text not null default 'School',
  district text not null default '',
  beat text not null default '',
  visit_date date not null default current_date,
  contact_mode text not null default 'In-person visit',
  contact text not null default '',
  phone text not null default '',
  opportunity text not null default '',
  students integer,
  supplier text not null default '',
  followup date,
  notes text not null default '',
  created_at timestamptz not null default now()
);

alter table public.schools add column if not exists client_type text not null default 'School';
alter table public.visits add column if not exists client_type text not null default 'School';
alter table public.visits add column if not exists contact_mode text not null default 'In-person visit';

-- Protected roles: new signups become salespeople. Only a project owner can
-- promote the manager through SQL Editor (never expose role changes to clients).
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  role text not null default 'salesperson' check (role in ('salesperson','manager')),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text not null default '';
insert into public.profiles (id,email) select id,email from auth.users on conflict (id) do nothing;
create or replace function public.handle_new_user_profile()
returns trigger language plpgsql security definer set search_path = public
as $$ begin insert into public.profiles (id,email,role) values (new.id,coalesce(new.email,''),case when lower(coalesce(new.email,''))=lower('sharad.akbari@consultavalon.com') then 'manager' else 'salesperson' end) on conflict (id) do update set email=excluded.email,role=case when lower(excluded.email)=lower('sharad.akbari@consultavalon.com') then 'manager' else public.profiles.role end; return new; end $$;
drop trigger if exists on_auth_user_profile_created on auth.users;
create trigger on_auth_user_profile_created after insert or update on auth.users
for each row execute function public.handle_new_user_profile();
create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'manager') $$;

create table if not exists public.visit_targets (
  id uuid primary key default gen_random_uuid(),
  salesperson_id uuid not null references auth.users(id) on delete cascade,
  period_type text not null check (period_type in ('weekly','monthly')),
  period_start date not null,
  visit_target integer not null check (visit_target >= 0),
  created_at timestamptz not null default now(),
  unique (salesperson_id, period_type, period_start)
);

alter table public.schools enable row level security;
alter table public.visits enable row level security;
alter table public.profiles enable row level security;
alter table public.visit_targets enable row level security;

drop policy if exists "Salespeople manage their own schools" on public.schools;
drop policy if exists "Salespeople and managers manage schools" on public.schools;
create policy "Salespeople and managers manage schools" on public.schools
  for all to authenticated using (user_id = (select auth.uid()) or (select public.is_manager()))
  with check (user_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "Salespeople manage their own visits" on public.visits;
drop policy if exists "Salespeople and managers manage visits" on public.visits;
create policy "Salespeople and managers manage visits" on public.visits
  for all to authenticated using (user_id = (select auth.uid()) or (select public.is_manager()))
  with check (user_id = (select auth.uid()) or (select public.is_manager()));

drop policy if exists "Users read own profile and managers read all" on public.profiles;
create policy "Users read own profile and managers read all" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_manager()));
drop policy if exists "Managers manage targets and users read own targets" on public.visit_targets;
create policy "Managers manage targets and users read own targets" on public.visit_targets
  for all to authenticated using (salesperson_id = (select auth.uid()) or (select public.is_manager()))
  with check ((select public.is_manager()));

create index if not exists schools_user_id_idx on public.schools(user_id);
create index if not exists visits_user_date_idx on public.visits(user_id, visit_date desc);
create index if not exists targets_person_period_idx on public.visit_targets(salesperson_id, period_start desc);

-- Grant the protected manager role to the designated master account.
insert into public.profiles (id,email,role)
select id,email,'manager' from auth.users
where lower(email) = lower('sharad.akbari@consultavalon.com')
on conflict (id) do update set email=excluded.email, role='manager';
