# MedBridge

MedBridge is a full-stack telemedicine and emergency care coordination app built with React, FastAPI, Supabase, and Groq.

![MedBridge](https://raw.githubusercontent.com/Pengui0/MedBridge/master/frontend/public/og-image.png)

## What it includes

### Patient / Citizen views
- **Clinical Triage** (`/symptoms`, `/triage`): Multi-step adaptive symptom interview backed by Groq (`llama-3.3-70b-versatile`) with urgency levels (`EMERGENCY`, `URGENT`, `ROUTINE`, `HOME_CARE`) and report saving.
- **Health Companion** (`/companion`): Chat interface that pulls context from the user's medications, bookings, mood logs, and scan history, checks for common drug interactions, and falls back to local responses when offline.
- **Care Chain** (`/care-chain`): Matches conditions to nearby hospitals and PHCs using OpenStreetMap Overpass data (with a cached Bengaluru hospital list as fallback) and estimates distance and transit ETA.
- **Diagnostics** (`/diagnostics`): Camera and audio capture flows (`skin`, `eye`, `nail`, `wound`, `cough`) with specialist review requests and a deduplicated report timeline (`/api/timeline/report-timeline`).
- **Telemedicine** (`/telemedicine`): Doctor directory with online presence, slot booking, pre-call chat, embedded Jitsi Meet video calls, and medication sync after prescriptions are issued.
- **Medications, Mood & History** (`/medications`, `/mood`, `/timeline`): Dose checklist, mood logging with PHQ-2 screening prompts, and a chronological event timeline.
- **Coverage Map** (`/map`): Leaflet map showing physician density, UHC scores, and hospital bed capacity.

### Doctor views
- **Teleconsult Portal** (`/telemedicine`): Toggle online status, view the booked patient queue, inspect submitted symptom reports, chat or start video calls, and issue prescriptions directly to the patient's medication list.
- **Scan Review Dashboard** (`/doctor`): Claim pending diagnostic scans routed by specialty and reply in real-time comment threads.

### Government views
- **Dashboard & Analytics** (`/gov`, `/gov-analytics`): Ward-level health desert metrics, response-time charts, alert status updates, and dispatch logs pulled from Supabase (with static fallback data when Supabase is not configured).

## Stack

- **Frontend:** React 18, Vite 5, React Router 6, Supabase JS, Leaflet / React-Leaflet, Framer Motion, Lucide Icons
- **Backend:** FastAPI, Uvicorn, Pydantic Settings, Groq Python SDK, SlowAPI, Sentry SDK, HTTPX, Redis (optional)
- **Database & Auth:** Supabase Auth (JWT) and PostgreSQL with Row-Level Security

## Repository layout

```text
.
├── backend/
│   ├── api/
│   │   ├── routes_auth.py
│   │   ├── routes_care.py
│   │   ├── routes_companion.py
│   │   ├── routes_diagnostics.py
│   │   ├── routes_gov.py
│   │   ├── routes_symptom.py
│   │   ├── routes_teleconsult.py
│   │   └── routes_timeline.py
│   ├── core/
│   │   ├── config.py
│   │   └── security.py
│   ├── tests/
│   ├── main.py
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── config/api.js
│   │   ├── context/AuthContext.jsx
│   │   ├── lib/supabase.js
│   │   └── pages/
│   ├── package.json
│   ├── vite.config.js
│   └── Dockerfile
├── supabase/
│   ├── schema.sql
│   ├── diagnostics_schema.sql
│   ├── migration_doctor_presence.sql
│   └── migration_health_systems.sql
└── docker-compose.yml
```

## Running locally

Requires Python 3.11+ and Node.js 20+.

### 1. Supabase database

Run these SQL files in order inside the Supabase SQL Editor:

1. `supabase/schema.sql`
2. `supabase/diagnostics_schema.sql`
3. `supabase/migration_doctor_presence.sql`
4. `supabase/migration_health_systems.sql`

### 2. Backend

From the repository root:

```powershell
Copy-Item backend\.env.example backend\.env
```

Fill in `backend/.env`:

```env
GROQ_API_KEY=your_groq_api_key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_KEY=your_supabase_service_role_key
SUPABASE_JWT_SECRET=your_supabase_jwt_secret
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
DEBUG=true
```

Optional settings in `backend/.env`:
- `REDIS_URL`: persists the teleconsult queue across restarts (defaults to in-memory storage if omitted)
- `SENTRY_DSN`: enables Sentry error/performance reporting (`send_default_pii=False`)

Install dependencies and start the server:

```powershell
python -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
uvicorn backend.main:app --reload --port 8000
```

- API root: `http://localhost:8000`
- Health check: `http://localhost:8000/health`
- Swagger docs (only when `DEBUG=true`): `http://localhost:8000/docs`

### 3. Frontend

```bash
cd frontend
cp .env.example .env
```

Set `frontend/.env`:

```env
VITE_API_URL=http://localhost:8000
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_KEY=your_supabase_anon_key
```

Install packages and start Vite:

```bash
npm install
npm run dev
```

Vite runs on `http://localhost:3000` (configured in `frontend/vite.config.js`).

## Docker Compose

Create a `.env` file in the project root containing `GROQ_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`, `ALLOWED_ORIGINS`, and `DEBUG`, then run:

```bash
docker compose up --build
```

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:8000`

## Tests and build checks

Run backend unit tests:

```powershell
pytest backend/tests/ -v --tb=short
```

Build the frontend for production:

```bash
cd frontend
npm run build
```

## Notes

- Keep `.env` files out of git (ignored via `.gitignore`).
- Triage and diagnostic results are informational only and are not a substitute for professional medical diagnosis or emergency care.
