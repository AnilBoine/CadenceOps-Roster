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

---

## Approach & Design Decisions (Assessment Section 8)

### 1. How did you model employees, brands, processes, pods, and their relationships?
- **Pods** group operations specialists and brands under a designated **Pod Lead** (`pods.lead_employee_id`).
- **Employees** store role (`pod_lead` | `specialist`), pod membership, preferred weekly off (`0–6`), weekly workday cap (`max_working_days_per_week`), shift window, and certified process skills (`CS`, `ACC`, `NDR`, `RET`, `OPS`).
- **Brands & Process Rules** separate *brand metadata* (`brands`) from *process-level operating calendars* (`brand_process_rules`). Each `(brand, process)` pair independently defines `calendar_mode` (`365_days`, `except_public_holidays`, `sundays_and_holidays_off`), `min_staff`, and day-of-week peak staffing (`peak_days_json`, `peak_min_staff`).
- **Assignments** form a many-to-many bridge (`employee_id`, `brand_id`, `process_id`) so one employee can cover all processes on a single-resource brand, multiple brands simultaneously, or share one process with teammates.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?
- **Pass 1 (Hard Constraints)**: Locks manual overrides (`is_manual_override = 1`), applies approved leaves (`L`) and comp-offs (`CO`), and assigns public holiday offs (`PH`) only when none of an employee's assigned processes operate on public holidays.
- **Pass 2 (Coverage-First Weekly Off Placement)**: For each 7-day window, evaluates candidate weekly-off days by checking whether removing the employee drops any required `(brand, process)` below `min_staff` or `peak_min_staff`. Non-operating days and multi-staffed days with surplus coverage score highest, followed by the employee's `preferred_weekly_off`.
- **Live Validation Engine**: Every generation, manual cell edit, leave approval/cancellation, or rule update triggers `getMonthlyRoster` validation, evaluating `actual >= required` across all `(date, brand, process)` cells and flagging uncovered slots, multi-brand cascades, consecutive workday violations, and preference adjustments.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?
- The seed dataset reflects realistic D2C staffing: **16 single-resource brands (80%)** and **4 multi-employee brands (20%)** spanning both separate-process splits (*Lumina Skin*, *Solstice Coffee*) and overlapping peak-coverage teams (*Kinetix Gear*, *Verve Botanics*).
- On multi-employee brands, the scheduler staggers weekly offs so teammates cover one another automatically. On single-resource brands operating `365_days` or `except_public_holidays`, any weekly off or leave immediately surfaces as a `single_resource_gap` with ranked Pod backup recommendations.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?
- The employee's approved leave (`L`), comp-off (`CO`), or weekly off (`WO`) is respected rather than silently generating an invalid working shift.
- The conflict detector flags every affected `(brand, process)` slot on that date as `Critical Gap`, groups multi-brand specialists into a `multi_brand_cascade` alert, and ranks eligible backup specialists from the same Pod (prioritizing float specialists and Pod Leads certified in that process) for 1-click backup assignment (`BK`).

### 5. How does your system handle conflicting requirements or insufficient staffing?
- Mandatory constraints (approved leaves, client operating requirements) are strictly separated from soft preferences (`preferred_weekly_off`).
- When a client operating requirement conflicts with a preferred weekly-off day on a multi-employee brand, the scheduler shifts the weekly off to protect client coverage and logs an explicit `Policy / Preference Notice`. When staffing is genuinely insufficient (e.g., peak day `1/2` or single-resource leave), it refuses to mask the shortfall and raises an actionable alert.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?
- **Automated**: Monthly calendar expansion, holiday/leave application, staggered weekly-off placement, cross-brand conflict detection, consecutive-day checks, and backup candidate ranking.
- **Human-Controlled**: Finalizing backup cover assignments (`BK`), approving/cancelling leaves, modifying client working-day rules, and applying manual shift overrides (`is_manual_override`), because operational exceptions (client SLA priorities, ad-hoc shift swaps) require manager judgment.

### 7. If the company doubled its team and brand count, what would you change about your solution?
- Move from SQLite to PostgreSQL with connection pooling, replace the greedy weekly-off pass with an ILP/CP-SAT constraint solver (OR-Tools) to optimize fairness globally across 70+ employees, and paginate/virtualize the 31-day company matrix by Pod.

### 8. If you had one additional week to work on this, what would you improve first?
- Add shift-window overlap detection (morning vs evening shifts), automated Pod Lead approval workflows with email/Slack change notifications, and multi-scenario roster comparison drafts before publishing a month's schedule.
