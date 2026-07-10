alter table public.doctors
add column if not exists last_seen_at timestamptz;
