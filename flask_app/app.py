import json
import os
import re
from pathlib import Path
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from db import get_connection, init_schema
from scheduler import generate_monthly_roster, get_days_in_month, get_monthly_roster

BASE_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = BASE_DIR / "dist"

app = Flask(__name__, static_folder=str(DIST_DIR), static_url_path="")
CORS(app)

VALID_MODES = {"365_days", "except_public_holidays", "sundays_and_holidays_off"}
VALID_STATUSES = {"W", "WO", "L", "CO", "PH", "BK"}


def is_valid_month(val: object) -> bool:
    return isinstance(val, str) and bool(re.match(r"^\d{4}-\d{2}$", val))


def is_valid_date(val: object) -> bool:
    return isinstance(val, str) and bool(re.match(r"^\d{4}-\d{2}-\d{2}$", val))


@app.before_request
def ensure_db() -> None:
    conn = get_connection()
    init_schema(conn)
    conn.close()


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "framework": "flask", "database": "sqlite"})


@app.get("/api/bootstrap")
def bootstrap():
    conn = get_connection()
    try:
        pods = [
            dict(r)
            for r in conn.execute(
                """SELECT p.*, e.name AS lead_name,
                          (SELECT COUNT(*) FROM employees em WHERE em.pod_id = p.id AND em.active = 1) AS member_count
                   FROM pods p
                   LEFT JOIN employees e ON e.id = p.lead_employee_id
                   ORDER BY p.id"""
            ).fetchall()
        ]
        processes = [dict(r) for r in conn.execute("SELECT * FROM processes ORDER BY id").fetchall()]
        employees = []
        for row in conn.execute(
            "SELECT e.*, p.name AS pod_name FROM employees e JOIN pods p ON p.id = e.pod_id WHERE e.active = 1 ORDER BY p.id, e.role DESC, e.name"
        ).fetchall():
            d = dict(row)
            d["skills"] = json.loads(d.pop("skills_json", "[]") or "[]")
            employees.append(d)

        brands = [
            dict(r)
            for r in conn.execute(
                "SELECT b.*, p.name AS pod_name FROM brands b JOIN pods p ON p.id = b.pod_id ORDER BY b.name"
            ).fetchall()
        ]
        rules = []
        for row in conn.execute(
            """SELECT r.*, b.name AS brand_name, pr.code AS process_code, pr.name AS process_name
               FROM brand_process_rules r
               JOIN brands b ON b.id = r.brand_id
               JOIN processes pr ON pr.id = r.process_id
               ORDER BY b.name, pr.id"""
        ).fetchall():
            d = dict(row)
            d["peak_days"] = json.loads(d.pop("peak_days_json", "[]") or "[]")
            rules.append(d)

        assignments = [
            dict(r)
            for r in conn.execute(
                """SELECT a.*, e.name AS employee_name, e.pod_id, p.name AS pod_name,
                          b.name AS brand_name, pr.code AS process_code, pr.name AS process_name
                   FROM assignments a
                   JOIN employees e ON e.id = a.employee_id
                   JOIN pods p ON p.id = e.pod_id
                   JOIN brands b ON b.id = a.brand_id
                   JOIN processes pr ON pr.id = a.process_id"""
            ).fetchall()
        ]
        holidays = [dict(r) for r in conn.execute("SELECT * FROM public_holidays ORDER BY date").fetchall()]
        leaves = [
            dict(r)
            for r in conn.execute(
                """SELECT l.*, e.name AS employee_name, p.name AS pod_name
                   FROM leaves l
                   JOIN employees e ON e.id = l.employee_id
                   JOIN pods p ON p.id = e.pod_id
                   ORDER BY l.start_date DESC, l.id DESC"""
            ).fetchall()
        ]
        return jsonify(
            {
                "pods": pods,
                "processes": processes,
                "employees": employees,
                "brands": brands,
                "rules": rules,
                "assignments": assignments,
                "holidays": holidays,
                "leaves": leaves,
                "available_months": ["2026-12", "2027-01", "2027-02"],
            }
        )
    finally:
        conn.close()


@app.get("/api/roster")
def get_roster():
    month = request.args.get("month", "2026-12")
    if not is_valid_month(month):
        return jsonify({"error": "Invalid month parameter. Expected YYYY-MM."}), 400
    conn = get_connection()
    try:
        return jsonify(get_monthly_roster(conn, month))
    finally:
        conn.close()


@app.post("/api/roster/generate")
def generate_roster():
    body = request.get_json(silent=True) or {}
    month = body.get("month")
    preserve = body.get("preserveManualOverrides", True) is not False
    if not is_valid_month(month):
        return jsonify({"error": "Invalid month. Expected YYYY-MM."}), 400
    conn = get_connection()
    try:
        return jsonify(generate_monthly_roster(conn, month, preserve))
    finally:
        conn.close()


@app.put("/api/roster/entry")
def update_roster_entry():
    body = request.get_json(silent=True) or {}
    month = body.get("month")
    date_str = body.get("date")
    emp_id = body.get("employee_id")
    status = body.get("status")
    if not is_valid_month(month) or not is_valid_date(date_str) or status not in VALID_STATUSES:
        return jsonify({"error": "Valid month, date, and status are required."}), 400
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO roster_entries (
                   month, date, employee_id, status, backup_for_brand_id,
                   backup_for_process_id, is_manual_override, notes
               ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
               ON CONFLICT(date, employee_id) DO UPDATE SET
                   status = excluded.status,
                   backup_for_brand_id = excluded.backup_for_brand_id,
                   backup_for_process_id = excluded.backup_for_process_id,
                   is_manual_override = 1,
                   notes = excluded.notes""",
            (
                month,
                date_str,
                int(emp_id),
                status,
                body.get("backup_for_brand_id"),
                body.get("backup_for_process_id"),
                str(body.get("notes") or "Manual edit"),
            ),
        )
        conn.commit()
        return jsonify(get_monthly_roster(conn, month))
    finally:
        conn.close()


@app.post("/api/roster/assign-backup")
def assign_backup():
    body = request.get_json(silent=True) or {}
    month = body.get("month")
    date_str = body.get("date")
    emp_id = body.get("employee_id")
    brand_id = body.get("brand_id")
    proc_id = body.get("process_id")
    if not is_valid_month(month) or not is_valid_date(date_str) or not emp_id or not brand_id:
        return jsonify({"error": "Valid month, date, employee_id, and brand_id are required."}), 400
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO roster_entries (
                   month, date, employee_id, status, backup_for_brand_id,
                   backup_for_process_id, is_manual_override, notes
               ) VALUES (?, ?, ?, 'BK', ?, ?, 1, 'Backup assigned')
               ON CONFLICT(date, employee_id) DO UPDATE SET
                   status = 'BK',
                   backup_for_brand_id = excluded.backup_for_brand_id,
                   backup_for_process_id = excluded.backup_for_process_id,
                   is_manual_override = 1,
                   notes = 'Backup assigned'""",
            (month, date_str, int(emp_id), int(brand_id), int(proc_id) if proc_id else None),
        )
        conn.commit()
        return jsonify(get_monthly_roster(conn, month))
    finally:
        conn.close()


@app.post("/api/leaves")
def create_leave():
    body = request.get_json(silent=True) or {}
    emp_id = body.get("employee_id")
    start_date = body.get("start_date")
    end_date = body.get("end_date")
    if not emp_id or not is_valid_date(start_date) or not is_valid_date(end_date):
        return jsonify({"error": "Valid employee_id, start_date, and end_date are required."}), 400
    ltype = body.get("leave_type", "planned_leave")
    status = body.get("status", "approved")
    reason = str(body.get("reason", ""))
    conn = get_connection()
    try:
        cur = conn.execute(
            "INSERT INTO leaves (employee_id, start_date, end_date, leave_type, status, reason) VALUES (?, ?, ?, ?, ?, ?)",
            (int(emp_id), start_date, end_date, ltype, status, reason),
        )
        if status == "approved":
            entry_status = "CO" if ltype == "comp_off" else "L"
            for d in get_days_in_month(start_date[:7]):
                if start_date <= d <= end_date:
                    conn.execute(
                        """UPDATE roster_entries
                           SET status = ?, backup_for_brand_id = NULL, backup_for_process_id = NULL, notes = ?
                           WHERE date = ? AND employee_id = ?""",
                        (entry_status, reason or "Approved leave", d, int(emp_id)),
                    )
        conn.commit()
        return jsonify({"id": cur.lastrowid}), 201
    finally:
        conn.close()


@app.post("/api/ai/conflict-summary")
def ai_conflict_summary():
    body = request.get_json(silent=True) or {}
    month = body.get("month", "2026-12")
    if not is_valid_month(month):
        return jsonify({"error": "Invalid month. Expected YYYY-MM."}), 400
    api_key = os.environ.get("GEMINI_API_KEY", "")
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        return jsonify({"error": "GEMINI_API_KEY is not configured."}), 502
    conn = get_connection()
    try:
        from google import genai
        roster = get_monthly_roster(conn, month)
        client = genai.Client(api_key=api_key)
        prompt = (
            f"Summarize the scheduling conflicts for {month} using ONLY this data:\n"
            f"Metrics: {json.dumps(roster['metrics'])}\n"
            f"Conflicts (up to 40): {json.dumps(roster['conflicts'][:40])}"
        )
        resp = client.models.generate_content(model="gemini-3.5-flash-lite", contents=prompt)
        return jsonify({
            "summary": (resp.text or "").strip(),
            "month": month,
            "critical_count": roster["metrics"]["critical_conflicts"],
            "warning_count": roster["metrics"]["warning_conflicts"],
        })
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502
    finally:
        conn.close()


@app.post("/api/ai/chat")
def ai_chat():
    body = request.get_json(silent=True) or {}
    month = body.get("month", "2026-12")
    question = str(body.get("question", "")).strip()
    if not is_valid_month(month) or not question:
        return jsonify({"error": "Valid month and question are required."}), 400
    api_key = os.environ.get("GEMINI_API_KEY", "")
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        return jsonify({"error": "GEMINI_API_KEY is not configured."}), 502
    conn = get_connection()
    try:
        from google import genai
        roster = get_monthly_roster(conn, month)
        employees = [dict(r) for r in conn.execute("SELECT name, role, pod_id FROM employees WHERE active = 1").fetchall()]
        brands = [dict(r) for r in conn.execute("SELECT name, pod_id, tier FROM brands").fetchall()]
        client = genai.Client(api_key=api_key)
        prompt = (
            f"Answer strictly from this live roster database snapshot for {month}.\n"
            f"Metrics: {json.dumps(roster['metrics'])}\n"
            f"Employees: {json.dumps(employees)}\n"
            f"Brands: {json.dumps(brands)}\n"
            f"Conflicts (up to 40): {json.dumps(roster['conflicts'][:40])}\n"
            f"Question: {question}"
        )
        resp = client.models.generate_content(model="gemini-3.5-flash-lite", contents=prompt)
        return jsonify({"answer": (resp.text or "").strip(), "month": month})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502
    finally:
        conn.close()


@app.get("/")
def serve_index():
    if DIST_DIR.exists():
        return send_from_directory(str(DIST_DIR), "index.html")
    return jsonify({"message": "Build the frontend with `npm run build` to serve static UI from Flask."})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
