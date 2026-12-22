# CadenceOps — Smart Roster Management System

A full-stack operational roster management platform built for D2C customer experience and operations teams managing multiple brands, processes, and pods.

## Architecture & Database

- **Database**: Normalized relational **SQLite** database (`data/roster.db`) with foreign-key constraints across `pods`, `employees`, `processes`, `brands`, `brand_process_rules`, `assignments`, `public_holidays`, `leaves`, `roster_runs`, and `roster_entries`.
- **Flask Backend (`/flask_app`)**: Python 3 + Flask + `sqlite3` REST API (`app.py`, `db.py`, `scheduler.py`, `requirements.txt`) connecting directly to `data/roster.db` and serving the compiled frontend bundle (`dist/`).
- **Preview Runtime (`server.ts`)**: Express + Node `node:sqlite` + Vite React TypeScript server running on port `3000` with identical API routes and shared `data/roster.db` persistence.
- **Frontend (`/src`)**: React 19 + TypeScript + Tailwind CSS operational workspace featuring 5 stakeholder roster views (Company-Wide, Pod-Wise, Brand-Wise, Process-Wise, Employee-Wise), live conflict detection, 1-click backup resolution, manual schedule overrides, and CSV export.

## Running Locally

Create a `.env` file in the project root (copied from `.env.example`) and set your free-tier Google AI Studio API key (`GEMINI_API_KEY`) to enable the Conflict Summary and Roster Assistant AI features on localhost (uses the free-tier `gemini-3.5-flash-lite` model by default).

### Option A: Flask + SQLite Backend (`http://localhost:5000`)
```bash
npm install && npm run build
cd flask_app
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

### Option B: Node/Express + Vite Dev Server (`http://localhost:3000`)
```bash
npm install
npm run dev
```
