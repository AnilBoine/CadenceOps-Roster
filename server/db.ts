import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'roster.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  initSchema(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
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

    CREATE TABLE IF NOT EXISTS company_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'operations',
      severity TEXT NOT NULL DEFAULT 'info',
      status TEXT NOT NULL DEFAULT 'open',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      pod_id INTEGER NULL REFERENCES pods(id) ON DELETE SET NULL,
      brand_id INTEGER NULL REFERENCES brands(id) ON DELETE SET NULL,
      employee_id INTEGER NULL REFERENCES employees(id) ON DELETE SET NULL,
      owner_name TEXT NOT NULL DEFAULT 'Ops Manager',
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_roster_month ON roster_entries(month);
    CREATE INDEX IF NOT EXISTS idx_leaves_dates ON leaves(start_date, end_date);
    CREATE INDEX IF NOT EXISTS idx_assignments_emp ON assignments(employee_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_brand ON assignments(brand_id);
    CREATE INDEX IF NOT EXISTS idx_company_events_date ON company_events(event_date DESC);
  `);
}
