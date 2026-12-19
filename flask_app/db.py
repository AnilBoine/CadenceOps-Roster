import os
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = Path(os.environ.get("ROSTER_DB_PATH", str(DATA_DIR / "roster.db")))


def get_connection() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS pods (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            lead_employee_id INTEGER NULL,
            description TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS processes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS employees (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            role TEXT NOT NULL DEFAULT 'specialist',
            pod_id INTEGER NOT NULL REFERENCES pods(id) ON DELETE RESTRICT,
            preferred_weekly_off INTEGER NOT NULL DEFAULT 0,
            max_working_days_per_week INTEGER NOT NULL DEFAULT 6,
            shift_window TEXT NOT NULL DEFAULT '09:30-18:30',
            skills_json TEXT NOT NULL DEFAULT '[]',
            active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS brands (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            pod_id INTEGER NOT NULL REFERENCES pods(id) ON DELETE RESTRICT,
            tier TEXT NOT NULL DEFAULT 'Standard',
            notes TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS brand_process_rules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
            process_id INTEGER NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
            calendar_mode TEXT NOT NULL DEFAULT 'except_public_holidays',
            min_staff INTEGER NOT NULL DEFAULT 1,
            peak_days_json TEXT NOT NULL DEFAULT '[]',
            peak_min_staff INTEGER NOT NULL DEFAULT 1,
            UNIQUE(brand_id, process_id)
        );

        CREATE TABLE IF NOT EXISTS assignments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
            brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
            process_id INTEGER NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
            is_primary INTEGER NOT NULL DEFAULT 1,
            UNIQUE(employee_id, brand_id, process_id)
        );

        CREATE TABLE IF NOT EXISTS public_holidays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS leaves (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            leave_type TEXT NOT NULL DEFAULT 'planned_leave',
            status TEXT NOT NULL DEFAULT 'approved',
            reason TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS roster_runs (
            month TEXT PRIMARY KEY,
            generated_at TEXT NOT NULL,
            published INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS roster_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            month TEXT NOT NULL,
            date TEXT NOT NULL,
            employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'W',
            backup_for_brand_id INTEGER NULL REFERENCES brands(id) ON DELETE SET NULL,
            backup_for_process_id INTEGER NULL REFERENCES processes(id) ON DELETE SET NULL,
            is_manual_override INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            UNIQUE(date, employee_id)
        );
        """
    )
    conn.commit()
