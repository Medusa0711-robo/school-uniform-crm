-- Run this in Supabase Dashboard > SQL Editor.
-- Each salesperson can only read and change their own records.
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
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
  district text not null default '',
  beat text not null default '',
  visit_date date not null default current_date,
  contact text not null default '',
  phone text not null default '',
  opportunity text not null default '',
  students integer,
  supplier text not null default '',
  followup date,
  notes text not null default '',
  created_at timestamptz not null default now()
);

alter table public.schools enable row level security;
alter table public.visits enable row level security;

drop policy if exists "Salespeople manage their own schools" on public.schools;
create policy "Salespeople manage their own schools" on public.schools
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Salespeople manage their own visits" on public.visits;
create policy "Salespeople manage their own visits" on public.visits
  for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create index if not exists schools_user_id_idx on public.schools(user_id);
create index if not exists visits_user_date_idx on public.visits(user_id, visit_date desc);
