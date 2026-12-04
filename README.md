# MedBridge

**Healthcare Access, AI Triage & Dead-Zone Intelligence Platform**

![MedBridge](https://raw.githubusercontent.com/Pengui0/MedBridge/master/frontend/public/og-image.png)

MedBridge is a full-stack telemedicine and emergency-response intelligence platform built to bridge healthcare deserts across India. It connects patients, doctors, and municipal health authorities through AI-assisted symptom triage, care-chain hospital routing, live teleconsultations, diagnostic screening, and ward-level infrastructure analytics.

---

## Key Capabilities

### Citizen Portal
- **Adaptive Clinical Triage** — Multi-turn AI symptom interview powered by Groq (`llama-3.3-70b-versatile`) with urgency classification (`EMERGENCY`, `URGENT`, `ROUTINE`, `HOME_CARE`) and structured clinical summaries.
- **Health Companion** — Conversational assistant with patient context awareness (medications, bookings, mood logs, diagnostics), drug-interaction alerts, and offline fallback support.
- **Care Chain Coordinator** — Condition-specific hospital matching and Haversine distance/ETA routing across PHCs, government hospitals, and tertiary trauma centres (with OpenStreetMap Overpass integration).
- **Sensor Diagnostics & Timeline** — On-demand camera/audio diagnostic workflows (`skin`, `eye`, `nail`, `wound`, `cough`) with specialist review routing and a deduplicated longitudinal report timeline.
- **Telemedicine & Prescriptions** — Doctor directory with live presence, slot booking, pre-call chat, embedded Jitsi Meet video consultations, and automated medication syncing.
- **Medication & Mood Tracking** — Daily dose adherence tracking and mood journaling with validated PHQ-2 screening prompts.

### Doctor Portal
- **Teleconsult Queue & Presence** — Online/offline availability heartbeat, patient appointment queue, pre-call symptom reports, and live patient chat.
- **Digital Prescriptions** — Post-consultation prescription issuance that syncs directly to the patient's medication schedule and health timeline.
- **Scan Review Dashboard** — Specialty-routed diagnostic scan queue with claim workflows and real-time doctor–patient comment threads.

### Government Portal
- **Dead-Zone Coverage Map** — Interactive Leaflet visualization of physician density, UHC coverage, hospital beds, and underserved regions.
- **Municipal Surveillance Analytics** — Ward-level crisis alerts, health-desert vs. PHC comparisons, response-time trends, budget allocation actions, and emergency dispatch tracking.

---

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite 5, React Router 6, Leaflet / React-Leaflet, Framer Motion, Lucide React |
| **Backend** | FastAPI, Uvicorn, Pydantic Settings, SlowAPI, Sentry SDK, HTTPX |
| **AI & Inference** | Groq SDK (`llama-3.3-70b-versatile` & vision models) |
| **Database & Auth** | Supabase (PostgreSQL, Row-Level Security, Supabase Auth JWTs) |
| **State & Real-Time** | Redis (optional teleconsult queue persistence with in-memory fallback), WebSockets, Jitsi Meet |
| **DevOps** | Docker, Docker Compose, Nginx, GitHub Actions CI |

---

## Project Structure

```text
MedBridge/
├── backend/
│   ├── api/
│   │   ├── routes_auth.py          # Supabase JWT verification & profile upsert
│   │   ├── routes_symptom.py       # Symptom assessment & adaptive AI triage
│   │   ├── routes_companion.py     # Health Companion chat & history
│   │   ├── routes_care.py          # Hospital capability matching & distance/ETA
│   │   ├── routes_teleconsult.py   # Queue management, online doctors & WebSocket signaling
│   │   ├── routes_diagnostics.py   # Camera/audio diagnostic scans & RL intervention layer
│   │   ├── routes_timeline.py      # Deduplicated triage & scan report timeline
│   │   └── routes_gov.py           # Municipal analytics & ward alert actions
│   ├── core/
│   │   ├── config.py               # Environment configuration (Pydantic BaseSettings)
│   │   └── security.py             # Bearer JWT decoding & Supabase token verification
│   ├── tests/                      # Pytest unit tests (auth, care chain, symptom logic)
│   ├── main.py                     # FastAPI app initialization, CORS, Sentry, SlowAPI
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── components/             # Navbar, MedicalIntakeModal, Medicalprofilepanel
│   │   ├── config/api.js           # Centralized authenticated fetch wrapper
│   │   ├── context/AuthContext.jsx # Supabase Auth session & role management
│   │   ├── lib/supabase.js         # Supabase client
│   │   └── pages/                  # Landing, Diagnostics, Companion, Map, Gov, Doctor, Telemedicine
│   ├── package.json
│   ├── vite.config.js              # Dev server configured on port 3000
│   └── Dockerfile
├── supabase/
│   ├── schema.sql                  # Core tables & Row-Level Security policies
│   ├── diagnostics_schema.sql      # Diagnostic scans, review routing & bandit state
│   ├── migration_doctor_presence.sql
│   └── migration_health_systems.sql
├── docker-compose.yml
└── PROJECT_ANALYSIS.md
```

---

## Local Setup

### Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- A **Supabase** project (for authentication and persistence) and a **Groq API key** (for AI triage, companion chat, and diagnostics)

### 1. Database Setup (Supabase)
In the Supabase SQL Editor, execute the schema scripts in order:
1. [`supabase/schema.sql`](supabase/schema.sql)
2. [`supabase/diagnostics_schema.sql`](supabase/diagnostics_schema.sql)
3. [`supabase/migration_doctor_presence.sql`](supabase/migration_doctor_presence.sql)
4. [`supabase/migration_health_systems.sql`](supabase/migration_health_systems.sql)

### 2. Backend Setup
From the repository root:

```powershell
Copy-Item backend\.env.example backend\.env
# Edit backend\.env with your real credentials

python -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
uvicorn backend.main:app --reload --port 8000
```

- API base URL: `http://localhost:8000`
- Health check: `http://localhost:8000/health`
- Interactive OpenAPI docs (when `DEBUG=true`): `http://localhost:8000/docs`

### 3. Frontend Setup
In a second terminal:

```bash
cd frontend
cp .env.example .env
# Edit frontend/.env with your VITE_API_URL, VITE_SUPABASE_URL, and VITE_SUPABASE_KEY

npm install
npm run dev
```

- Frontend URL: `http://localhost:3000` (configured in `frontend/vite.config.js`)

---

## Docker Compose

Create a root `.env` file with your backend environment variables, then run:

```bash
docker compose up --build
```

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8000`

---

## Environment Variables

### Backend (`backend/.env`)
| Variable | Required | Description |
|---|---|---|
| `GROQ_API_KEY` | Yes (for AI) | Groq API key for triage, companion chat, and vision diagnostics |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Yes | Supabase `service_role` key (server-side only; never expose to frontend) |
| `SUPABASE_JWT_SECRET` | Yes | Supabase JWT secret used to verify Bearer tokens |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS origins (defaults include `localhost:3000` and `localhost:5173`) |
| `REDIS_URL` | No | Redis connection URL for persistent teleconsult queue |
| `SENTRY_DSN` | No | Sentry DSN for backend error & performance monitoring (`send_default_pii=False`) |
| `DEBUG` | No | Set `true` locally to expose `/docs` and `/redoc` |

### Frontend (`frontend/.env`)
| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | Yes | Backend API base URL (default: `http://localhost:8000`) |
| `VITE_SUPABASE_URL` | Yes | Supabase project URL |
| `VITE_SUPABASE_KEY` | Yes | Supabase public `anon` key |

> **Security Note:** Never commit `.env` files or real credentials. All `.env` files are excluded via `.gitignore`.

---

## Testing & Verification

### Backend Unit Tests
```powershell
pytest backend/tests/ -v --tb=short
```

### Frontend Production Build
```bash
cd frontend
npm run build
```

---

## Clinical Disclaimer

MedBridge is an informational triage, care-navigation, and telemedicine coordination platform. AI-generated triage summaries and diagnostic outputs do **not** constitute a medical diagnosis or replace qualified clinical judgement. In a medical emergency, contact local emergency services (`108` in India) immediately.
