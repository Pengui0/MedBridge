# MedBridge v3

Healthcare dead zone intelligence platform.

## What it does

**Citizen view:** Symptom assessment → Care chain routing → Health Companion AI → Medications → Mood tracking → Telemedicine → Dead zone map

**Government view:** Ward-level heatmap dashboard → Infrastructure gap alerts → Facility analytics → Global dead zone map

## Tech stack

- **Frontend:** React + Vite + Leaflet
- **Backend:** FastAPI (Python)
- **AI:** Groq API — Llama 3.3 70B (Health Companion chat + symptom narration)

## Setup

### Backend
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env
# Add your GROQ_API_KEY to .env
uvicorn main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
# Opens at http://localhost:3000
```

The frontend Vite dev server proxies `/api/*` to the backend automatically — no CORS issues in development.

## Features

| Feature | Status |
|---|---|
| Health Companion | Real Groq AI (Llama 3.3 70B) |
| Symptom Checker narration | Real Groq AI |
| Care Chain routing | Structured logic + GPS directions |
| Dead Zone Map | Leaflet + radius overlays + layer toggles |
| Mood Tracker | sessionStorage persistence |
| Medication Tracker | sessionStorage persistence + add/remove |
| Government Dashboard | Stable ward heatmap + alerts |
| Telemedicine | Provider cards + consultation actions |

## Notes

- Mood and medication data persist for the browser session only (no backend DB)
- Auth is frontend-only (sessionStorage) — suitable for hackathon demo
- Health timeline events are illustrative demo data
