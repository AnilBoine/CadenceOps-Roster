import calendar
import json
import sqlite3
from datetime import date
from typing import Any, Dict, List, Set


def get_days_in_month(month: str) -> List[str]:
    year_s, mon_s = month.split("-")
    year, mon = int(year_s), int(mon_s)
    num_days = calendar.monthrange(year, mon)[1]
    return [f"{year:04d}-{mon:02d}-{d:02d}" for d in range(1, num_days + 1)]


def get_weekday_sunday0(date_str: str) -> int:
    y, m, d = [int(x) for x in date_str.split("-")]
    # Python weekday(): Mon=0..Sun=6 -> convert to Sun=0..Sat=6
    return (date(y, m, d).weekday() + 1) % 7


def get_required_staff(
    calendar_mode: str,
    min_staff: int,
    peak_days: List[int],
    peak_min_staff: int,
    date_str: str,
    holiday_set: Set[str],
) -> int:
    wd = get_weekday_sunday0(date_str)
    is_sunday = wd == 0
    is_holiday = date_str in holiday_set
    if calendar_mode == "sundays_and_holidays_off" and (is_sunday or is_holiday):
        return 0
    if calendar_mode == "except_public_holidays" and is_holiday:
        return 0
    if wd in peak_days:
        return max(min_staff, peak_min_staff)
    return min_staff


def generate_monthly_roster(
    conn: sqlite3.Connection, month: str, preserve_manual: bool = True
) -> Dict[str, Any]:
    days = get_days_in_month(month)
    first_day, last_day = days[0], days[-1]

    employees = [
        dict(r)
        for r in conn.execute(
            "SELECT e.*, p.name AS pod_name FROM employees e JOIN pods p ON p.id = e.pod_id WHERE e.active = 1"
        ).fetchall()
    ]
    rules = [
        dict(r)
        for r in conn.execute(
            """SELECT r.*, b.name AS brand_name, b.pod_id, p.name AS pod_name,
                      pr.code AS process_code, pr.name AS process_name
               FROM brand_process_rules r
               JOIN brands b ON b.id = r.brand_id
               JOIN pods p ON p.id = b.pod_id
               JOIN processes pr ON pr.id = r.process_id"""
        ).fetchall()
    ]
    assignments = [dict(r) for r in conn.execute("SELECT * FROM assignments").fetchall()]
    holidays = {
        r["date"]
        for r in conn.execute(
            "SELECT date FROM public_holidays WHERE date >= ? AND date <= ?",
            (first_day, last_day),
        ).fetchall()
    }
    leaves = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ?",
            (last_day, first_day),
        ).fetchall()
    ]

    manual_map: Dict[str, Dict[str, Any]] = {}
    if preserve_manual:
        for r in conn.execute(
            "SELECT * FROM roster_entries WHERE month = ? AND is_manual_override = 1",
            (month,),
        ).fetchall():
            manual_map[f"{r['date']}:{r['employee_id']}"] = dict(r)

    emp_assigns: Dict[int, List[Dict[str, Any]]] = {}
    rule_assigns: Dict[str, List[int]] = {}
    for a in assignments:
        emp_assigns.setdefault(a["employee_id"], []).append(a)
        rule_assigns.setdefault(f"{a['brand_id']}:{a['process_id']}", []).append(a["employee_id"])

    rule_map = {f"{r['brand_id']}:{r['process_id']}": r for r in rules}
    plan: Dict[str, Dict[str, Any]] = {}

    for d in days:
        is_hol = d in holidays
        for emp in employees:
            key = f"{d}:{emp['id']}"
            if key in manual_map:
                m = manual_map[key]
                plan[key] = {
                    "status": m["status"],
                    "backup_for_brand_id": m["backup_for_brand_id"],
                    "backup_for_process_id": m["backup_for_process_id"],
                    "is_manual_override": 1,
                    "notes": m["notes"] or "Manual override preserved",
                }
                continue

            leave = next(
                (l for l in leaves if l["employee_id"] == emp["id"] and l["start_date"] <= d <= l["end_date"]),
                None,
            )
            if leave:
                plan[key] = {
                    "status": "CO" if leave["leave_type"] == "comp_off" else "L",
                    "backup_for_brand_id": None,
                    "backup_for_process_id": None,
                    "is_manual_override": 0,
                    "notes": leave["reason"] or "Approved absence",
                }
                continue

            my_assigns = emp_assigns.get(emp["id"], [])
            if is_hol:
                needs_hol = any(
                    rule_map.get(f"{a['brand_id']}:{a['process_id']}", {}).get("calendar_mode") == "365_days"
                    for a in my_assigns
                )
                if not needs_hol:
                    plan[key] = {
                        "status": "PH",
                        "backup_for_brand_id": None,
                        "backup_for_process_id": None,
                        "is_manual_override": 0,
                        "notes": "Public holiday off",
                    }
                    continue

            plan[key] = {
                "status": "W",
                "backup_for_brand_id": None,
                "backup_for_process_id": None,
                "is_manual_override": 0,
                "notes": "",
            }

    weeks = [days[i : i + 7] for i in range(0, len(days), 7)]
    for emp in employees:
        my_assigns = emp_assigns.get(emp["id"], [])
        for w_days in weeks:
            if len(w_days) < 4:
                continue
            if any(plan[f"{d}:{emp['id']}"]["status"] == "WO" for d in w_days):
                continue

            best_day = None
            best_score = -10**9
            for d in w_days:
                cell = plan[f"{d}:{emp['id']}"]
                if cell["is_manual_override"] or cell["status"] != "W":
                    continue
                wd = get_weekday_sunday0(d)
                score = 50 if wd == emp["preferred_weekly_off"] else (10 if wd == 0 else 0)
                uncovered = 0
                zero_req = True
                for a in my_assigns:
                    r = rule_map.get(f"{a['brand_id']}:{a['process_id']}")
                    if not r:
                        continue
                    peak_days = json.loads(r["peak_days_json"] or "[]")
                    req = get_required_staff(
                        r["calendar_mode"], r["min_staff"], peak_days, r["peak_min_staff"], d, holidays
                    )
                    if req > 0:
                        zero_req = False
                        team = rule_assigns.get(f"{a['brand_id']}:{a['process_id']}", [])
                        avail = sum(
                            1
                            for tid in team
                            if tid != emp["id"] and plan[f"{d}:{tid}"]["status"] in ("W", "BK")
                        )
                        if avail < req:
                            uncovered += 1
                score += 200 if zero_req else (120 if uncovered == 0 else -uncovered * 100)
                if score > best_score:
                    best_score = score
                    best_day = d

            if best_day:
                plan[f"{best_day}:{emp['id']}"]["status"] = "WO"
                plan[f"{best_day}:{emp['id']}"]["notes"] = "Scheduled weekly off"

    conn.execute("DELETE FROM roster_entries WHERE month = ?", (month,))
    for d in days:
        for emp in employees:
            c = plan[f"{d}:{emp['id']}"]
            conn.execute(
                """INSERT INTO roster_entries (
                       month, date, employee_id, status, backup_for_brand_id,
                       backup_for_process_id, is_manual_override, notes
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    month,
                    d,
                    emp["id"],
                    c["status"],
                    c["backup_for_brand_id"],
                    c["backup_for_process_id"],
                    c["is_manual_override"],
                    c["notes"],
                ),
            )
    conn.execute(
        """INSERT INTO roster_runs (month, generated_at, published)
           VALUES (?, datetime('now'), 0)
           ON CONFLICT(month) DO UPDATE SET generated_at = datetime('now')""",
        (month,),
    )
    conn.commit()
    return get_monthly_roster(conn, month)


def get_monthly_roster(conn: sqlite3.Connection, month: str) -> Dict[str, Any]:
    days = get_days_in_month(month)
    first_day, last_day = days[0], days[-1]

    entries = [
        dict(r)
        for r in conn.execute(
            """SELECT re.*, b.name AS backup_for_brand_name, pr.code AS backup_for_process_code
               FROM roster_entries re
               LEFT JOIN brands b ON b.id = re.backup_for_brand_id
               LEFT JOIN processes pr ON pr.id = re.backup_for_process_id
               WHERE re.month = ?
               ORDER BY re.date, re.employee_id""",
            (month,),
        ).fetchall()
    ]
    if not entries:
        return generate_monthly_roster(conn, month, False)

    employees = [
        dict(r)
        for r in conn.execute(
            "SELECT e.*, p.name AS pod_name FROM employees e JOIN pods p ON p.id = e.pod_id WHERE e.active = 1"
        ).fetchall()
    ]
    rules = [
        dict(r)
        for r in conn.execute(
            """SELECT r.*, b.name AS brand_name, b.pod_id, p.name AS pod_name,
                      pr.code AS process_code, pr.name AS process_name
               FROM brand_process_rules r
               JOIN brands b ON b.id = r.brand_id
               JOIN pods p ON p.id = b.pod_id
               JOIN processes pr ON pr.id = r.process_id"""
        ).fetchall()
    ]
    assignments = [dict(r) for r in conn.execute("SELECT * FROM assignments").fetchall()]
    holidays = {
        r["date"]
        for r in conn.execute(
            "SELECT date FROM public_holidays WHERE date >= ? AND date <= ?",
            (first_day, last_day),
        ).fetchall()
    }

    entry_map = {f"{e['date']}:{e['employee_id']}": e for e in entries}
    rule_assigns: Dict[str, List[int]] = {}
    for a in assignments:
        rule_assigns.setdefault(f"{a['brand_id']}:{a['process_id']}", []).append(a["employee_id"])

    coverage = []
    conflicts = []
    total_req = 0
    covered = 0

    for d in days:
        for rule in rules:
            peak_days = json.loads(rule["peak_days_json"] or "[]")
            req = get_required_staff(
                rule["calendar_mode"], rule["min_staff"], peak_days, rule["peak_min_staff"], d, holidays
            )
            assigned_ids = rule_assigns.get(f"{rule['brand_id']}:{rule['process_id']}", [])
            working_ids = [
                eid for eid in assigned_ids if entry_map.get(f"{d}:{eid}", {}).get("status") == "W"
            ]
            backup_ids = [
                emp["id"]
                for emp in employees
                if entry_map.get(f"{d}:{emp['id']}", {}).get("backup_for_brand_id") == rule["brand_id"]
                and entry_map.get(f"{d}:{emp['id']}", {}).get("status") in ("W", "BK")
                and emp["id"] not in working_ids
            ]
            actual = len(working_ids) + len(backup_ids)
            status = "off_day" if req == 0 else ("covered" if actual >= req else "understaffed")
            if req > 0:
                total_req += 1
                if actual >= req:
                    covered += 1
            coverage.append(
                {
                    "date": d,
                    "brand_id": rule["brand_id"],
                    "brand_name": rule["brand_name"],
                    "pod_id": rule["pod_id"],
                    "pod_name": rule["pod_name"],
                    "process_id": rule["process_id"],
                    "process_code": rule["process_code"],
                    "process_name": rule["process_name"],
                    "calendar_mode": rule["calendar_mode"],
                    "required": req,
                    "actual": actual,
                    "status": status,
                    "assigned_employee_ids": assigned_ids,
                    "working_employee_ids": working_ids,
                    "backup_employee_ids": backup_ids,
                }
            )
            if status == "understaffed":
                conflicts.append(
                    {
                        "id": f"gap:{d}:{rule['brand_id']}:{rule['process_id']}",
                        "severity": "critical",
                        "category": "single_resource_gap" if len(assigned_ids) <= 1 else "insufficient_staffing",
                        "date": d,
                        "brand_id": rule["brand_id"],
                        "brand_name": rule["brand_name"],
                        "process_id": rule["process_id"],
                        "process_code": rule["process_code"],
                        "title": f"{rule['brand_name']} ({rule['process_code']}) understaffed ({actual}/{req})",
                        "explanation": f"Required {req} specialist(s) on {d}, actual {actual}.",
                        "suggested_backups": [],
                    }
                )

    run_row = conn.execute("SELECT generated_at FROM roster_runs WHERE month = ?", (month,)).fetchone()
    return {
        "month": month,
        "days": days,
        "generated_at": run_row["generated_at"] if run_row else None,
        "entries": entries,
        "coverage": coverage,
        "conflicts": conflicts,
        "metrics": {
            "total_employees": len(employees),
            "total_brands": len({r["brand_id"] for r in rules}),
            "total_required_slots": total_req,
            "covered_slots": covered,
            "coverage_rate": round((covered / total_req) * 100, 1) if total_req else 100.0,
            "critical_conflicts": len(conflicts),
            "warning_conflicts": 0,
        },
    }
