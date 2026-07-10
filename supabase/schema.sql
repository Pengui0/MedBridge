-- MedBridge Supabase Schema
-- Run in Supabase SQL Editor: https://app.supabase.com/project/_/sql

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- Users table (extended profile — Supabase Auth handles credentials)
create table if not exists public.users (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  email       text not null unique,
  role        text not null default 'citizen' check (role in ('citizen', 'doctor', 'government')),
  profile_complete boolean default false,
  last_seen   timestamptz default now(),
  created_at  timestamptz default now()
);

-- Doctors table
create table if not exists public.doctors (
  id          uuid primary key references public.users(id) on delete cascade,
  specialty   text,
  license_no  text,
  hospital    text,
  online      boolean default false,
  last_seen_at timestamptz,
  created_at  timestamptz default now()
);

-- Triage reports
create table if not exists public.triage_reports (
  id               uuid primary key default uuid_generate_v4(),
  user_id          uuid not null references public.users(id) on delete cascade,
  initial_symptoms text,
  age              int,
  gender           text,
  urgency          text,
  specialty_needed text,
  clinical_summary text,
  conditions       jsonb,
  recommendations  jsonb,
  created_at       timestamptz default now()
);

-- Companion chat messages
create table if not exists public.companion_messages (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references public.users(id) on delete cascade,
  session_id text not null default 'default',
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz default now()
);

-- Bookings (teleconsult)
create table if not exists public.bookings (
  id         uuid primary key default uuid_generate_v4(),
  patient_id uuid not null references public.users(id) on delete cascade,
  doctor_id  uuid references public.doctors(id),
  reason     text,
  status     text default 'pending' check (status in ('pending', 'accepted', 'live-call', 'completed', 'cancelled')),
  created_at timestamptz default now()
);

-- User settings (theme etc.)
create table if not exists public.user_settings (
  user_id    uuid primary key references public.users(id) on delete cascade,
  theme      text default 'dark',
  updated_at timestamptz default now()
);

-- ── Row Level Security ──────────────────────────────────────────────────────

alter table public.users             enable row level security;
alter table public.doctors           enable row level security;
alter table public.triage_reports    enable row level security;
alter table public.companion_messages enable row level security;
alter table public.bookings          enable row level security;
alter table public.user_settings     enable row level security;

-- Users: own row only
create policy "users_select_own" on public.users for select using (auth.uid() = id);
create policy "users_update_own" on public.users for update using (auth.uid() = id);
create policy "users_insert_own" on public.users for insert with check (auth.uid() = id);

-- Doctors: readable by authenticated users, writable by owner
create policy "doctors_select_all"  on public.doctors for select using (auth.role() = 'authenticated');
create policy "doctors_write_own"   on public.doctors for all    using (auth.uid() = id);

-- Triage reports: own only
create policy "triage_own" on public.triage_reports for all using (auth.uid() = user_id);

-- Companion messages: own only
create policy "companion_own" on public.companion_messages for all using (auth.uid() = user_id);

-- Bookings: patient sees own, doctors see accepted ones
create policy "bookings_patient_own"  on public.bookings for select using (auth.uid() = patient_id);
create policy "bookings_doctor_view"  on public.bookings for select using (
  exists (select 1 from public.doctors where id = auth.uid())
);
create policy "bookings_patient_insert" on public.bookings for insert with check (auth.uid() = patient_id);
create policy "bookings_update_doctor"  on public.bookings for update using (
  auth.uid() = doctor_id or auth.uid() = patient_id
);

-- User settings: own only
create policy "settings_own" on public.user_settings for all using (auth.uid() = user_id);

-- Backend service role bypasses RLS (used by FastAPI with SUPABASE_SERVICE_KEY)
-- No additional policy needed — service_role key bypasses RLS by default in Supabase.

-- Mood logs
create table if not exists public.mood_logs (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references public.users(id) on delete cascade,
  val        int  not null check (val between 1 and 5),
  label      text,
  note       text,
  created_at timestamptz default now()
);
alter table public.mood_logs enable row level security;
create policy "mood_own" on public.mood_logs for all using (auth.uid() = user_id);

-- Medications
create table if not exists public.medications (
  id          uuid primary key default uuid_generate_v4(),
  patient_id  uuid not null references public.users(id) on delete cascade,
  name        text not null,
  dose        text,
  times       jsonb default '[]',
  taken       jsonb default '[]',
  type        text,
  prescribed  boolean default false,
  created_at  timestamptz default now()
);
alter table public.medications enable row level security;
create policy "meds_patient_own"    on public.medications for all    using (auth.uid() = patient_id);
create policy "meds_doctor_insert"  on public.medications for insert with check (
  exists (select 1 from public.doctors where id = auth.uid())
);

-- Chat messages (teleconsult)
create table if not exists public.chat_messages (
  id          uuid primary key default uuid_generate_v4(),
  booking_id  uuid not null references public.bookings(id) on delete cascade,
  sender_id   uuid not null,
  sender_name text,
  sender_role text check (sender_role in ('doctor', 'citizen', 'government')),
  message     text not null,
  created_at  timestamptz default now()
);
alter table public.chat_messages enable row level security;
create policy "chat_booking_parties" on public.chat_messages for all using (
  exists (
    select 1 from public.bookings b
    where b.id = booking_id
    and (b.patient_id = auth.uid() or b.doctor_id = auth.uid())
  )
);

-- Prescriptions
create table if not exists public.prescriptions (
  id           uuid primary key default uuid_generate_v4(),
  doctor_id    uuid not null references public.users(id) on delete cascade,
  patient_id   uuid references public.users(id),
  doctor_name  text,
  patient_name text,
  meds         jsonb default '[]',
  notes        text,
  created_at   timestamptz default now()
);
alter table public.prescriptions enable row level security;
create policy "presc_doctor_own"   on public.prescriptions for all    using (auth.uid() = doctor_id);
create policy "presc_patient_view" on public.prescriptions for select using (auth.uid() = patient_id);

-- Health timeline
create table if not exists public.health_timeline (
  id          uuid primary key default uuid_generate_v4(),
  patient_id  uuid not null references public.users(id) on delete cascade,
  event       text not null,
  description text,
  highlight   boolean default false,
  date        text,
  created_at  timestamptz default now()
);
alter table public.health_timeline enable row level security;
create policy "timeline_own" on public.health_timeline for all using (auth.uid() = patient_id);

-- Bookings update: add missing columns if not present
alter table public.bookings add column if not exists doctor_name  text;
alter table public.bookings add column if not exists patient_name text;
alter table public.bookings add column if not exists date         text;
alter table public.bookings add column if not exists time         text;
alter table public.bookings add column if not exists reason       text;
alter table public.bookings add column if not exists report       text;

-- Ward alert actions (gov dashboard budget allocations)
create table if not exists public.ward_alert_actions (
  id               uuid primary key default uuid_generate_v4(),
  alert_id         text not null,
  status           text not null,
  budget_allocated numeric default 0,
  actioned_by      uuid references public.users(id),
  actioned_at      timestamptz default now()
);
alter table public.ward_alert_actions enable row level security;
create policy "ward_alerts_gov_only" on public.ward_alert_actions for all using (
  exists (select 1 from public.users where id = auth.uid() and role = 'government')
);
