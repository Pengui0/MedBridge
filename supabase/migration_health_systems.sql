-- Health Systems Table for Dead Zone Map
-- Run this in Supabase SQL Editor to add real country health data

CREATE TABLE IF NOT EXISTS public.health_systems (
  id               uuid primary key default uuid_generate_v4(),
  iso              text unique not null,
  name             text not null,
  lat              float8 not null,
  lng              float8 not null,
  physicians       float8 not null,
  uhc              int not null,
  beds             int not null,
  score            int not null,
  region           text not null,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- Enable RLS (public read-only access for map data)
alter table public.health_systems enable row level security;
create policy "health_systems_select_all" on public.health_systems for select using (true);

-- Seed with sample data (copy COUNTRY_DATA from your app)
-- INSERT INTO public.health_systems (iso, name, lat, lng, physicians, uhc, beds, score, region)
-- VALUES 
--   ('IND', 'India', 20.6, 78.9, 7.3, 65, 5, 55, 'South Asia'),
--   ('BFA', 'Burkina Faso', 12.4, -1.6, 0.7, 43, 4, 26, 'Sub-Saharan Africa'),
--   ... (add country records here)
-- ;
