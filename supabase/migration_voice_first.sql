-- MedBridge Voice-First Migration
-- Safe additive migration — run in Supabase SQL Editor after schema.sql

alter table public.user_settings
  add column if not exists preferred_language text default 'en-IN',
  add column if not exists voice_tts_enabled boolean default true;

alter table public.triage_reports
  add column if not exists voice_transcript text,
  add column if not exists intake_language text default 'en-IN',
  add column if not exists structured_intake jsonb;

create table if not exists public.consultation_notes (
  id                     uuid primary key default uuid_generate_v4(),
  booking_id             uuid references public.bookings(id) on delete cascade,
  patient_id             uuid not null references public.users(id) on delete cascade,
  doctor_id              uuid references public.users(id) on delete set null,
  raw_dictation          text,
  structured_draft       jsonb not null default '{}'::jsonb,
  patient_summary        text,
  patient_confirmed      boolean default false,
  clinician_verified     boolean default false,
  verified_at            timestamptz,
  language               text default 'en-IN',
  created_at             timestamptz default now()
);

alter table public.consultation_notes enable row level security;

create policy "consult_notes_patient_select" on public.consultation_notes
  for select using (auth.uid() = patient_id);

create policy "consult_notes_patient_confirm" on public.consultation_notes
  for update using (auth.uid() = patient_id);

create policy "consult_notes_doctor_all" on public.consultation_notes
  for all using (
    auth.uid() = doctor_id
    or exists (select 1 from public.doctors where id = auth.uid())
  );
