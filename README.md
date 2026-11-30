# MedBridge

![MedBridge](https://raw.githubusercontent.com/Pengui0/MedBridge/master/frontend/public/og-image.png)

---

MedBridge is a full-stack healthcare access and emergency-response demo. It combines a React frontend with a FastAPI backend and optional AI, Supabase, Sentry, and Redis integrations.

## Features

### Citizen
- Symptom intake that decides if you need self-care, clinic care, or urgent support
- Health Companion chat powered by Groq when configured
- Guided medication tracking + mood logging
- Teleconsultation UI for doctor interaction
- Dead zone map that visualizes underserved areas and active incidents

### Government
- Ward and region heatmaps for infrastructure blind spots
- Facility analytics + capacity insights
- Alert system for emerging healthcare gaps
- Policy-ready dashboard for crisis planning

## Run locally

Requirements: Python 3.11+ and Node.js/npm.

### 1. Configure the backend

From the repository root, copy the backend environment template:

```powershell
Copy-Item backend\.env.example backend\.env
```

Edit `backend/.env` and add the credentials for the services you want to enable. The backend reads its environment from this file. Groq, Supabase, Sentry, and Redis integrations can be left unconfigured if you don't need them; some features, such as AI chat or authentication, will then be unavailable.

### 2. Start the backend

In PowerShell, from the repository root:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```

The API is available at `http://localhost:8000`. Set `DEBUG=true` in `backend/.env` to enable the interactive API docs at `http://localhost:8000/docs`.

### 3. Start the frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The frontend is served at `http://localhost:3000` (the port configured in Vite). It connects to the API at `http://localhost:8000` by default. To use a different API URL, set `VITE_API_URL` in the frontend environment.

## Run with Docker Compose

Docker Compose exposes the frontend at `http://localhost:3000` and the API at `http://localhost:8000`. Unlike the local backend setup, Compose reads its variables from a `.env` file in the repository root. Create that file with the settings you need:

```env
GROQ_API_KEY=
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
SUPABASE_JWT_SECRET=
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
DEBUG=false
```

Then start the containers from the repository root:

```powershell
docker compose up --build
```

Stop the containers with `docker compose down`. Never commit either `.env` file.

## Backend environment variables

The template is [`backend/.env.example`](backend/.env.example). Common settings include:

```env
GROQ_API_KEY=
WISPR_FLOW_API_KEY=
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
SUPABASE_JWT_SECRET=
SENTRY_DSN=
REDIS_URL=
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
DEBUG=false
```

Never commit `.env` files or real credentials. `.env` files are excluded by `.gitignore`.

## Project structure

```text
.
├── backend/              # FastAPI app + AI endpoints
├── frontend/             # React + Vite client
├── supabase/             # SQL schema / migrations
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

## Push changes to GitHub

Check which branch you're on:

```powershell
git branch --show-current
```

Commit your changes, then push your current branch:

```powershell
git add README.md
git commit -m "Update README"
$branch = git branch --show-current
git push -u origin $branch
```

If Git reports that `origin` is not configured, add your GitHub repository as the remote first:

```powershell
git remote add origin https://github.com/Pengui0/MedBridge.git
```
