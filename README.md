# MedBridge

> The ambulance for healthcare dead zones — built for bold demos, wild ideas, and AI-powered patient rescue.

![MedBridge](https://raw.githubusercontent.com/Pengui0/MedBridge/master/frontend/public/og-image.png)

---

## What this beast does

MedBridge is a full-stack hackathon platform that turns healthcare deserts into emergency-aware, AI-assisted systems.

### Citizen mode
- Symptom intake that decides if you need self-care, clinic care, or urgent support
- Health Companion chat powered by Groq Llama 3.3 70B
- Guided medication tracking + mood logging
- Teleconsultation UI for doctor interaction
- Dead zone map that visualizes underserved areas and active incidents

### Government mode
- Ward and region heatmaps for infrastructure blind spots
- Facility analytics + capacity insights
- Alert system for emerging healthcare gaps
- Policy-ready dashboard for crisis planning

---

## Why this repo is awesome

- **Frontend:** React + Vite + Leaflet for fluid map interaction
- **Backend:** FastAPI with modular API routers
- **AI:** Real Groq API integration for symptom narration and companion chat
- **Security-aware:** `.env` configuration, Sentry hooks, rate limiting skeleton
- **Demo-ready:** mobile-first UI, map overlays, and a data-rich government dashboard

---

## Quickstart: Run it locally

### 1) Backend
```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1   # PowerShell
pip install -r requirements.txt
copy .env.example .env
# edit .env with your keys
uvicorn backend.main:app --reload --port 8000
```

### 2) Frontend
```bash
cd frontend
npm install
npm run dev
```

### 3) Use it
- Frontend default: `http://localhost:5173`
- Backend API: `http://localhost:8000`
- Open FastAPI docs: `http://localhost:8000/docs`

---

## Environment variables

Create `.env` from `.env.example` and fill in the real values.

```env
GROQ_API_KEY=<your_groq_api_key>
SUPABASE_URL=<your_supabase_url>
SUPABASE_SERVICE_KEY=<your_supabase_service_key>
SUPABASE_JWT_SECRET=<your_supabase_jwt_secret>
SENTRY_DSN=<your_sentry_dsn>
REDIS_URL=<your_redis_url>
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
DEBUG=true
```

> ⚠️ Never commit real secrets. This repo has already been cleaned of leaked keys.

---

## Project structure

```text
.
├── backend/              # FastAPI app + AI endpoints
├── frontend/             # React + Vite client
├── supabase/             # SQL schema / migrations
├── .github/              # CI / workflow config
├── docker-compose.yml    # Local container orchestration
├── README.md             # YOU ARE HERE
└── PROJECT_ANALYSIS.md   # deep-dive architecture + security notes
```

---

## Core modules

### Backend
- `backend/main.py` — API bootstrapping, middleware, routing
- `backend/api/routes_symptom.py` — symptom assessment logic
- `backend/api/routes_companion.py` — Groq health chat + AI narration
- `backend/api/routes_gov.py` — government dashboard data
- `backend/api/routes_teleconsult.py` — telemedicine simulation
- `backend/core/config.py` — env settings and secrets handling

### Frontend
- `frontend/src/pages/*` — app pages for landing, companion, diagnostics, dashboard
- `frontend/src/components/*` — reusable UI widgets
- `frontend/src/context/AuthContext.jsx` — demo authentication flow
- `frontend/src/config/api.js` — API URL configuration

---

## What to improve next

This repo is a launchpad, not a production system. High-value upgrades:
- Add a real database and persistent user state
- Harden auth with true backend login and JWT validation
- Remove demo-only in-memory session storage
- Add formal tests for API logic and UI flows
- Protect Groq and Supabase keys with vaults / environment secrets

---

## Game plan for contributors

1. Clone it
2. Create your own GitHub secret store
3. Wire up `.env`
4. Start backend + frontend
5. Open `/docs` and demo the AI flows
6. Add a README section for your own feature branch

---

## Ready for action

This repo is now live at: `https://github.com/Pengui0/MedBridge`

If you want, I can also add:
- a flashy project logo and demo screenshot
- a prettier feature badge section
- a “roadmap” checklist for real product polish
- a `.gitignore` entry to keep `.zip` files out forever
