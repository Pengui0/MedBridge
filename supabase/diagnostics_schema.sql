-- ============================================================
-- MedBridge Diagnostics — Supabase Schema Additions
-- Run in Supabase SQL Editor AFTER existing schema.sql
-- ============================================================

-- ── 1. Diagnostic scan results ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS diagnostic_scans (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scan_type     TEXT NOT NULL CHECK (scan_type IN ('skin','eye','nail','wound','cough')),
  mode          TEXT DEFAULT 'demo',           -- 'demo' | 'ai'
  result        JSONB NOT NULL,               -- full JSON from /scan/image or /scan/cough
  urgency       TEXT,                         -- extracted for quick filtering
  confidence    NUMERIC(4,3),                 -- 0.000 – 1.000
  notes         TEXT,
  scanned_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scans_user_at  ON diagnostic_scans(user_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_scans_type     ON diagnostic_scans(scan_type);

-- RLS
ALTER TABLE diagnostic_scans ENABLE ROW LEVEL SECURITY;

CREATE POLICY scans_select ON diagnostic_scans
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY scans_insert ON diagnostic_scans
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY scans_delete ON diagnostic_scans
  FOR DELETE USING (auth.uid() = user_id);

-- Review requests for doctor follow-up on a specific scan.
CREATE TABLE IF NOT EXISTS scan_reviews (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id             UUID NOT NULL REFERENCES diagnostic_scans(id) ON DELETE CASCADE,
  patient_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  patient_name        TEXT,
  scan_type           TEXT NOT NULL CHECK (scan_type IN ('skin','eye','nail','wound','cough')),
  urgency             TEXT,
  observed_pattern    TEXT,
  image_data_url      TEXT,
  review_category     TEXT NOT NULL DEFAULT 'General Medicine',
  review_specialty    TEXT NOT NULL DEFAULT 'General Medicine',
  allowed_specialties TEXT[] NOT NULL DEFAULT ARRAY['General Medicine','General Physician'],
  routing_reason      TEXT,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','closed')),
  claimed_by          UUID REFERENCES auth.users(id),
  claimed_by_name     TEXT,
  created_at          TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scan_reviews_patient ON scan_reviews(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_reviews_status  ON scan_reviews(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_reviews_route   ON scan_reviews USING GIN (allowed_specialties);

ALTER TABLE scan_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY scan_reviews_patient_select ON scan_reviews
  FOR SELECT USING (auth.uid() = patient_id);

CREATE POLICY scan_reviews_patient_insert ON scan_reviews
  FOR INSERT WITH CHECK (auth.uid() = patient_id);

CREATE POLICY scan_reviews_doctor_select ON scan_reviews
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.doctors d
      WHERE d.id = auth.uid()
      AND (
        scan_reviews.claimed_by = auth.uid()
        OR lower(coalesce(d.specialty, '')) IN ('general medicine','general physician','family medicine','internal medicine','gp')
        OR lower(coalesce(d.specialty, '')) IN (
          SELECT lower(allowed) FROM unnest(scan_reviews.allowed_specialties) AS allowed
        )
      )
    )
  );

CREATE POLICY scan_reviews_doctor_update ON scan_reviews
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.doctors d
      WHERE d.id = auth.uid()
      AND (
        scan_reviews.claimed_by = auth.uid()
        OR lower(coalesce(d.specialty, '')) IN ('general medicine','general physician','family medicine','internal medicine','gp')
        OR lower(coalesce(d.specialty, '')) IN (
          SELECT lower(allowed) FROM unnest(scan_reviews.allowed_specialties) AS allowed
        )
      )
    )
  );

CREATE TABLE IF NOT EXISTS scan_review_comments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id     UUID NOT NULL REFERENCES scan_reviews(id) ON DELETE CASCADE,
  author_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name   TEXT,
  author_role   TEXT CHECK (author_role IN ('citizen','doctor','government')),
  body          TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scan_review_comments_review
  ON scan_review_comments(review_id, created_at);

ALTER TABLE scan_review_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY scan_review_comments_participants ON scan_review_comments
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM scan_reviews r
      WHERE r.id = review_id
      AND (
        r.patient_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.doctors d WHERE d.id = auth.uid())
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM scan_reviews r
      WHERE r.id = review_id
      AND (
        r.patient_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.doctors d WHERE d.id = auth.uid())
      )
    )
  );


-- ── 2. Passive monitoring time-series ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS passive_readings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  modality      TEXT NOT NULL CHECK (modality IN ('rppg','gait','cough_ambient','tremor')),
  value         NUMERIC NOT NULL,
  confidence    NUMERIC(4,3) DEFAULT 0.80,
  drift_flag    BOOLEAN DEFAULT FALSE,
  alert_text    TEXT,
  metadata      JSONB DEFAULT '{}'::jsonb,
  recorded_at   TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_passive_user_mod
  ON passive_readings(user_id, modality, recorded_at DESC);

ALTER TABLE passive_readings ENABLE ROW LEVEL SECURITY;

CREATE POLICY passive_select ON passive_readings
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY passive_insert ON passive_readings
  FOR INSERT WITH CHECK (auth.uid() = user_id);


-- ── 3. RL bandit state (persistent across restarts) ───────────────────────────

CREATE TABLE IF NOT EXISTS bandit_state (
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action        TEXT NOT NULL,
  a_diag        NUMERIC[] NOT NULL DEFAULT '{1,1,1,1,1}',  -- diagonal of A matrix
  b_vec         NUMERIC[] NOT NULL DEFAULT '{0,0,0,0,0}',  -- b vector
  total_pulls   INTEGER DEFAULT 0,
  last_updated  TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, action)
);

ALTER TABLE bandit_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY bandit_rw ON bandit_state
  FOR ALL USING (auth.uid() = user_id);


-- ── 4. Longitudinal snapshots (weekly aggregates) ─────────────────────────────

CREATE TABLE IF NOT EXISTS longitudinal_snapshots (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start    DATE NOT NULL,
  hr_mean       NUMERIC,      -- resting BPM average
  hr_std        NUMERIC,
  gait_mean     NUMERIC,      -- gait stability score 0-1
  cough_mean    NUMERIC,      -- ambient cough frequency
  tremor_mean   NUMERIC,
  drift_flags   TEXT[],       -- list of flagged modalities this week
  created_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_longi_user_week
  ON longitudinal_snapshots(user_id, week_start DESC);

ALTER TABLE longitudinal_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY longi_select ON longitudinal_snapshots
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY longi_insert ON longitudinal_snapshots
  FOR INSERT WITH CHECK (auth.uid() = user_id);


-- ============================================================
-- INTEGRATION CHECKLIST
-- ============================================================

/*
BACKEND — 3 steps:

1. Register router in backend/main.py:
   -----------------------------------------
   from backend.api.routes_diagnostics import router as diagnostics_router
   app.include_router(diagnostics_router, prefix="/api/diagnostics", tags=["diagnostics"])
   -----------------------------------------

2. Add file to backend/api/routes_diagnostics.py
   (the file you already received)

3. No new pip packages needed — uses existing:
   groq, fastapi, pydantic, slowapi


FRONTEND — 3 steps:

1. Copy Diagnostics.jsx → frontend/src/pages/Diagnostics.jsx

2. Add import to frontend/src/App.jsx:
   -----------------------------------------
   import Diagnostics from './pages/Diagnostics';
   -----------------------------------------
   Add route inside <Routes>:
   -----------------------------------------
   <Route path="/diagnostics" element={<Protected><ErrorBoundary><Diagnostics/></ErrorBoundary></Protected>}/>
   -----------------------------------------

3. Add nav link to frontend/src/components/Navbar.jsx:
   -----------------------------------------
   { path: '/diagnostics', label: 'Diagnostics', icon: '🩺' }
   -----------------------------------------
   (match exact format of your existing nav items)


SUPABASE — Run diagnostics_schema.sql in SQL Editor.
  No migration tool needed for hackathon.
  For production: wrap in an Alembic/Flyway migration.


ENVIRONMENT — No new env vars needed.
  Uses existing GROQ_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY.


PRODUCTION UPGRADE PATH (post-hackathon):
  - Replace mock classifier in cough_scan() with ONNX model call
  - Replace _bandit_state dict with Supabase bandit_state table reads/writes
  - Replace mock longitudinal_summary() with Supabase time-series query:
      SELECT date_trunc('week', recorded_at) AS week, modality, avg(value)
      FROM passive_readings
      WHERE user_id = $1 AND recorded_at > now() - interval '$2 days'
      GROUP BY week, modality ORDER BY week;
  - Add federated learning gradient aggregation endpoint (privacy-preserving)
*/
