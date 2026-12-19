import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db.ts';
import { seedCompanyEventsIfEmpty, seedIfEmpty } from './server/seed.ts';
import {
  generateMonthlyRoster,
  getDaysInMonth,
  getMonthlyRoster,
} from './server/scheduler.ts';
import {
  answerRosterQuestion,
  generateConflictSummary,
  generateFairnessAudit,
  generateHandoverDigest,
  generateSwapPlan,
  parseNaturalCommand,
  simulateLeaveImpact,
} from './server/ai.ts';
import { redactSensitiveOutput } from './server/promptGuard.ts';
import type {
  CalendarMode,
  EventCategory,
  EventSeverity,
  EventStatus,
  LeaveStatus,
  LeaveType,
  RosterStatus,
} from './src/types.ts';

const VALID_MODES = new Set<CalendarMode>([
  '365_days',
  'except_public_holidays',
  'sundays_and_holidays_off',
]);
const VALID_STATUSES = new Set<RosterStatus>(['W', 'WO', 'L', 'CO', 'PH', 'BK']);
const VALID_LEAVE_TYPES = new Set<LeaveType>(['planned_leave', 'comp_off', 'unavailable']);
const VALID_LEAVE_STATUSES = new Set<LeaveStatus>(['approved', 'pending', 'cancelled']);
const VALID_EVENT_CATEGORIES = new Set<EventCategory>([
  'operations',
  'roster_change',
  'client_escalation',
  'onboarding',
  'sla_review',
  'policy_update',
  'audit',
]);
const VALID_EVENT_SEVERITIES = new Set<EventSeverity>(['info', 'warning', 'critical']);
const VALID_EVENT_STATUSES = new Set<EventStatus>(['open', 'in_progress', 'resolved']);

function isValidMonth(m: unknown): m is string {
  return typeof m === 'string' && /^\d{4}-\d{2}$/.test(m);
}

function isValidDate(d: unknown): d is string {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
}

const aiRateWindows = new Map<string, number[]>();
const AI_RATE_LIMIT_MAX = 25;
const AI_RATE_WINDOW_MS = 60_000;

function checkAiRateLimit(req: Request, res: Response, next: () => void) {
  const key = req.ip || 'anon';
  const now = Date.now();
  const recent = (aiRateWindows.get(key) || []).filter((ts) => now - ts < AI_RATE_WINDOW_MS);
  if (recent.length >= AI_RATE_LIMIT_MAX) {
    res.status(429).json({ error: 'Too many AI requests. Please wait a minute and try again.' });
    return;
  }
  recent.push(now);
  aiRateWindows.set(key, recent);
  next();
}

function csvSafe(val: unknown): string {
  const s = String(val ?? '');
  const escaped = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${escaped.replace(/"/g, '""')}"`;
}

function logCompanyEvent(
  db: ReturnType<typeof getDb>,
  params: {
    event_date: string;
    category: EventCategory;
    severity: EventSeverity;
    status: EventStatus;
    title: string;
    description: string;
    pod_id?: number | null;
    brand_id?: number | null;
    employee_id?: number | null;
    owner_name?: string;
    source?: 'manual' | 'system';
  }
) {
  db.prepare(
    `INSERT INTO company_events (
       event_date, category, severity, status, title, description,
       pod_id, brand_id, employee_id, owner_name, source
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.event_date,
    params.category,
    params.severity,
    params.status,
    params.title,
    params.description,
    params.pod_id ?? null,
    params.brand_id ?? null,
    params.employee_id ?? null,
    params.owner_name || 'Ops Manager',
    params.source || 'system'
  );
}

async function startServer() {
  const db = getDb();
  seedIfEmpty(db);
  seedCompanyEventsIfEmpty(db);
  // Ensure default month 2026-12 is generated on first boot
  getMonthlyRoster(db, '2026-12');

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Public health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', database: 'sqlite' });
  });

  // Bootstrap all core entities (pods, processes, employees, brands, rules, assignments, holidays, leaves, events)
  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    const pods = db
      .prepare(
        `SELECT p.*, e.name as lead_name,
                (SELECT COUNT(*) FROM employees em WHERE em.pod_id = p.id AND em.active = 1) as member_count
         FROM pods p
         LEFT JOIN employees e ON e.id = p.lead_employee_id
         ORDER BY p.id`
      )
      .all();

    const processes = db.prepare('SELECT * FROM processes ORDER BY id').all();

    const rawEmployees = db
      .prepare(
        `SELECT e.*, p.name as pod_name
         FROM employees e
         JOIN pods p ON p.id = e.pod_id
         WHERE e.active = 1
         ORDER BY p.id, e.role DESC, e.name`
      )
      .all() as Array<Record<string, unknown>>;

    const employees = rawEmployees.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      pod_id: row.pod_id,
      pod_name: row.pod_name,
      preferred_weekly_off: row.preferred_weekly_off,
      max_working_days_per_week: row.max_working_days_per_week,
      shift_window: row.shift_window,
      skills: JSON.parse(String(row.skills_json || '[]')),
      active: row.active,
    }));

    const brands = db
      .prepare(
        `SELECT b.*, p.name as pod_name
         FROM brands b
         JOIN pods p ON p.id = b.pod_id
         ORDER BY b.name`
      )
      .all();

    const rawRules = db
      .prepare(
        `SELECT r.*, b.name as brand_name, pr.code as process_code, pr.name as process_name
         FROM brand_process_rules r
         JOIN brands b ON b.id = r.brand_id
         JOIN processes pr ON pr.id = r.process_id
         ORDER BY b.name, pr.id`
      )
      .all() as Array<Record<string, unknown>>;

    const rules = rawRules.map((r) => ({
      id: r.id,
      brand_id: r.brand_id,
      brand_name: r.brand_name,
      process_id: r.process_id,
      process_code: r.process_code,
      process_name: r.process_name,
      calendar_mode: r.calendar_mode,
      min_staff: r.min_staff,
      peak_days: JSON.parse(String(r.peak_days_json || '[]')),
      peak_min_staff: r.peak_min_staff,
    }));

    const assignments = db
      .prepare(
        `SELECT a.*, e.name as employee_name, e.pod_id, p.name as pod_name,
                b.name as brand_name, pr.code as process_code, pr.name as process_name
         FROM assignments a
         JOIN employees e ON e.id = a.employee_id
         JOIN pods p ON p.id = e.pod_id
         JOIN brands b ON b.id = a.brand_id
         JOIN processes pr ON pr.id = a.process_id
         ORDER BY b.name, pr.id, e.name`
      )
      .all();

    const holidays = db
      .prepare('SELECT * FROM public_holidays ORDER BY date')
      .all();

    const leaves = db
      .prepare(
        `SELECT l.*, e.name as employee_name, p.name as pod_name
         FROM leaves l
         JOIN employees e ON e.id = l.employee_id
         JOIN pods p ON p.id = e.pod_id
         ORDER BY l.start_date DESC, l.id DESC`
      )
      .all();

    const events = db
      .prepare(
        `SELECT ce.*, p.name as pod_name, b.name as brand_name, e.name as employee_name
         FROM company_events ce
         LEFT JOIN pods p ON p.id = ce.pod_id
         LEFT JOIN brands b ON b.id = ce.brand_id
         LEFT JOIN employees e ON e.id = ce.employee_id
         ORDER BY ce.event_date DESC, ce.id DESC`
      )
      .all();

    res.json({
      pods,
      processes,
      employees,
      brands,
      rules,
      assignments,
      holidays,
      leaves,
      events,
      available_months: ['2026-12', '2027-01', '2027-02'],
    });
  });

  // Get monthly roster + coverage + conflicts
  app.get('/api/roster', (req: Request, res: Response) => {
    const month = typeof req.query.month === 'string' ? req.query.month : '2026-12';
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month parameter. Expected YYYY-MM.' });
      return;
    }
    const payload = getMonthlyRoster(db, month);
    res.json(payload);
  });

  // Generate or regenerate monthly roster
  app.post('/api/roster/generate', (req: Request, res: Response) => {
    const month = req.body?.month;
    const preserveManualOverrides = req.body?.preserveManualOverrides !== false;
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    const payload = generateMonthlyRoster(db, month, preserveManualOverrides);
    res.json(payload);
  });

  // Manual cell edit + immediate live validation
  app.put('/api/roster/entry', (req: Request, res: Response) => {
    const {
      month,
      date,
      employee_id,
      status,
      backup_for_brand_id,
      backup_for_process_id,
      notes,
    } = req.body || {};

    if (!isValidMonth(month) || !isValidDate(date)) {
      res.status(400).json({ error: 'Valid month (YYYY-MM) and date (YYYY-MM-DD) are required.' });
      return;
    }
    const empId = Number(employee_id);
    if (!Number.isInteger(empId) || empId <= 0) {
      res.status(400).json({ error: 'Valid employee_id is required.' });
      return;
    }
    if (!VALID_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid roster status.' });
      return;
    }

    const bBrandId =
      backup_for_brand_id !== null && backup_for_brand_id !== undefined && backup_for_brand_id !== ''
        ? Number(backup_for_brand_id)
        : null;
    const bProcId =
      backup_for_process_id !== null && backup_for_process_id !== undefined && backup_for_process_id !== ''
        ? Number(backup_for_process_id)
        : null;

    db.prepare(
      `INSERT INTO roster_entries (
         month, date, employee_id, status, backup_for_brand_id,
         backup_for_process_id, is_manual_override, notes
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(date, employee_id) DO UPDATE SET
         status = excluded.status,
         backup_for_brand_id = excluded.backup_for_brand_id,
         backup_for_process_id = excluded.backup_for_process_id,
         is_manual_override = 1,
         notes = excluded.notes`
    ).run(month, date, empId, status, bBrandId, bProcId, String(notes || 'Manual schedule edit'));

    const payload = getMonthlyRoster(db, month);
    res.json(payload);
  });

  // 1-Click Backup Assignment for a conflict
  app.post('/api/roster/assign-backup', (req: Request, res: Response) => {
    const { month, date, employee_id, brand_id, process_id } = req.body || {};
    if (!isValidMonth(month) || !isValidDate(date)) {
      res.status(400).json({ error: 'Valid month and date are required.' });
      return;
    }
    const empId = Number(employee_id);
    const brandId = Number(brand_id);
    const procId = process_id ? Number(process_id) : null;

    if (!Number.isInteger(empId) || !Number.isInteger(brandId)) {
      res.status(400).json({ error: 'Valid employee_id and brand_id are required.' });
      return;
    }

    const brand = db.prepare('SELECT name FROM brands WHERE id = ?').get(brandId) as
      | { name: string }
      | undefined;
    const proc = procId
      ? (db.prepare('SELECT code FROM processes WHERE id = ?').get(procId) as
          | { code: string }
          | undefined)
      : undefined;

    const noteText = `Backup assigned for ${brand?.name || 'Brand'}${proc ? ` (${proc.code})` : ''}`;

    db.prepare(
      `INSERT INTO roster_entries (
         month, date, employee_id, status, backup_for_brand_id,
         backup_for_process_id, is_manual_override, notes
       ) VALUES (?, ?, ?, 'BK', ?, ?, 1, ?)
       ON CONFLICT(date, employee_id) DO UPDATE SET
         status = 'BK',
         backup_for_brand_id = excluded.backup_for_brand_id,
         backup_for_process_id = excluded.backup_for_process_id,
         is_manual_override = 1,
         notes = excluded.notes`
    ).run(month, date, empId, brandId, procId, noteText);

    const payload = getMonthlyRoster(db, month);
    logCompanyEvent(db, {
      event_date: date,
      category: 'roster_change',
      severity: 'info',
      status: 'resolved',
      title: `Backup Cover Assigned · ${brand?.name || 'Brand'}`,
      description: noteText,
      brand_id: brandId,
      employee_id: empId,
      source: 'system',
    });
    res.json(payload);
  });

  // CSV Export of monthly roster
  app.get('/api/roster/export', (req: Request, res: Response) => {
    const month = typeof req.query.month === 'string' ? req.query.month : '2026-12';
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month.' });
      return;
    }
    const days = getDaysInMonth(month);
    const payload = getMonthlyRoster(db, month);
    const employees = db
      .prepare(
        `SELECT e.id, e.name, e.role, p.name as pod_name
         FROM employees e
         JOIN pods p ON p.id = e.pod_id
         WHERE e.active = 1
         ORDER BY p.id, e.role DESC, e.name`
      )
      .all() as Array<{ id: number; name: string; role: string; pod_name: string }>;

    const entryMap = new Map<string, string>();
    for (const e of payload.entries) {
      entryMap.set(`${e.date}:${e.employee_id}`, e.status);
    }

    const header = ['Employee', 'Pod', 'Role', ...days.map((d) => d.slice(8))].map(csvSafe).join(',');
    const rows = employees.map((emp) => {
      const cells = days.map((d) => entryMap.get(`${d}:${emp.id}`) || '-');
      return [emp.name, emp.pod_name, emp.role, ...cells].map(csvSafe).join(',');
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="roster-${month}.csv"`);
    res.send([header, ...rows].join('\n'));
  });

  // --- CRUD: Employees ---
  app.post('/api/employees', (req: Request, res: Response) => {
    const {
      name,
      email,
      role,
      pod_id,
      preferred_weekly_off,
      shift_window,
      skills,
    } = req.body || {};

    if (!name || !email || !pod_id) {
      res.status(400).json({ error: 'Name, email, and pod_id are required.' });
      return;
    }

    const cleanRole = role === 'pod_lead' || role === 'ops_manager' ? role : 'specialist';
    const prefOff = Math.min(6, Math.max(0, Number(preferred_weekly_off ?? 0)));
    const skillList = Array.isArray(skills) ? skills.map(String) : ['CS'];

    try {
      const result = db
        .prepare(
          `INSERT INTO employees (
             name, email, role, pod_id, preferred_weekly_off,
             max_working_days_per_week, shift_window, skills_json, active
           ) VALUES (?, ?, ?, ?, ?, 6, ?, ?, 1)`
        )
        .run(
          String(name).trim(),
          String(email).trim(),
          cleanRole,
          Number(pod_id),
          prefOff,
          String(shift_window || '09:30-18:30'),
          JSON.stringify(skillList)
        );
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/employees/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid employee id' });
      return;
    }
    const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as
      | {
          id: number;
          role: string;
          pod_id: number;
          preferred_weekly_off: number;
          shift_window: string;
          skills_json: string;
        }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    const { role, pod_id, preferred_weekly_off, shift_window, skills } = req.body || {};
    const cleanRole =
      role === 'pod_lead' || role === 'ops_manager' || role === 'specialist'
        ? role
        : existing.role;
    const cleanPodId = pod_id ? Number(pod_id) : existing.pod_id;
    const cleanPrefOff =
      preferred_weekly_off !== undefined
        ? Math.min(6, Math.max(0, Number(preferred_weekly_off)))
        : existing.preferred_weekly_off;
    const cleanShift = shift_window ? String(shift_window).trim() : existing.shift_window;
    const cleanSkills = Array.isArray(skills)
      ? JSON.stringify(skills.map(String))
      : existing.skills_json;

    db.prepare(
      `UPDATE employees
       SET role = ?, pod_id = ?, preferred_weekly_off = ?, shift_window = ?, skills_json = ?
       WHERE id = ?`
    ).run(cleanRole, cleanPodId, cleanPrefOff, cleanShift, cleanSkills, id);
    res.json({ ok: true });
  });

  app.delete('/api/employees/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid employee id' });
      return;
    }
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- CRUD: Brands & Rules ---
  app.post('/api/brands', (req: Request, res: Response) => {
    const { name, pod_id, tier, notes, process_id, calendar_mode, min_staff } = req.body || {};
    if (!name || !pod_id) {
      res.status(400).json({ error: 'Brand name and pod_id are required.' });
      return;
    }

    try {
      db.exec('BEGIN TRANSACTION;');
      const brandRes = db
        .prepare('INSERT INTO brands (name, pod_id, tier, notes) VALUES (?, ?, ?, ?)')
        .run(
          String(name).trim(),
          Number(pod_id),
          tier === 'Enterprise' || tier === 'Growth' ? tier : 'Standard',
          String(notes || '')
        );
      const brandId = Number(brandRes.lastInsertRowid);

      if (process_id && VALID_MODES.has(calendar_mode)) {
        db.prepare(
          `INSERT INTO brand_process_rules (brand_id, process_id, calendar_mode, min_staff, peak_days_json, peak_min_staff)
           VALUES (?, ?, ?, ?, '[]', ?)`
        ).run(brandId, Number(process_id), calendar_mode, Math.max(1, Number(min_staff || 1)), Math.max(1, Number(min_staff || 1)));
      }
      db.exec('COMMIT;');
      logCompanyEvent(db, {
        event_date: new Date().toISOString().slice(0, 10),
        category: 'onboarding',
        severity: 'info',
        status: 'open',
        title: `New Brand Registered · ${String(name).trim()}`,
        description: `Registered ${String(name).trim()} (${tier || 'Standard'}) in company register.`,
        pod_id: Number(pod_id),
        brand_id: brandId,
        source: 'system',
      });
      res.status(201).json({ id: brandId });
    } catch (err: unknown) {
      db.exec('ROLLBACK;');
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/brands/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid brand id.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM brands WHERE id = ?').get(id) as
      | { id: number; pod_id: number; tier: string; notes: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Brand not found.' });
      return;
    }
    const { pod_id, tier, notes } = req.body || {};
    const cleanPod = pod_id ? Number(pod_id) : existing.pod_id;
    const cleanTier =
      tier === 'Enterprise' || tier === 'Growth' || tier === 'Standard' ? tier : existing.tier;
    const cleanNotes = notes !== undefined ? String(notes) : existing.notes;
    db.prepare('UPDATE brands SET pod_id = ?, tier = ?, notes = ? WHERE id = ?').run(
      cleanPod,
      cleanTier,
      cleanNotes,
      id
    );
    res.json({ ok: true });
  });

  app.put('/api/rules/:id', (req: Request, res: Response) => {
    const ruleId = Number(req.params.id);
    const { calendar_mode, min_staff, peak_days, peak_min_staff } = req.body || {};
    if (!Number.isInteger(ruleId) || ruleId <= 0) {
      res.status(400).json({ error: 'Invalid rule id.' });
      return;
    }
    if (!VALID_MODES.has(calendar_mode)) {
      res.status(400).json({ error: 'Invalid calendar_mode.' });
      return;
    }
    const minS = Math.max(1, Number(min_staff || 1));
    const peakS = Math.max(minS, Number(peak_min_staff || minS));
    const pDays = Array.isArray(peak_days)
      ? peak_days.map(Number).filter((d) => d >= 0 && d <= 6)
      : [];

    db.prepare(
      `UPDATE brand_process_rules
       SET calendar_mode = ?, min_staff = ?, peak_days_json = ?, peak_min_staff = ?
       WHERE id = ?`
    ).run(calendar_mode, minS, JSON.stringify(pDays), peakS, ruleId);

    res.json({ ok: true });
  });

  app.post('/api/rules', (req: Request, res: Response) => {
    const { brand_id, process_id, calendar_mode, min_staff, peak_days, peak_min_staff } = req.body || {};
    if (!brand_id || !process_id || !VALID_MODES.has(calendar_mode)) {
      res.status(400).json({ error: 'brand_id, process_id, and valid calendar_mode are required.' });
      return;
    }
    const minS = Math.max(1, Number(min_staff || 1));
    const peakS = Math.max(minS, Number(peak_min_staff || minS));
    const pDays = Array.isArray(peak_days)
      ? peak_days.map(Number).filter((d) => d >= 0 && d <= 6)
      : [];

    db.prepare(
      `INSERT INTO brand_process_rules (brand_id, process_id, calendar_mode, min_staff, peak_days_json, peak_min_staff)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(brand_id, process_id) DO UPDATE SET
         calendar_mode = excluded.calendar_mode,
         min_staff = excluded.min_staff,
         peak_days_json = excluded.peak_days_json,
         peak_min_staff = excluded.peak_min_staff`
    ).run(Number(brand_id), Number(process_id), calendar_mode, minS, JSON.stringify(pDays), peakS);

    res.status(201).json({ ok: true });
  });

  // --- CRUD: Assignments ---
  app.post('/api/assignments', (req: Request, res: Response) => {
    const { employee_id, brand_id, process_id } = req.body || {};
    if (!employee_id || !brand_id || !process_id) {
      res.status(400).json({ error: 'employee_id, brand_id, and process_id are required.' });
      return;
    }
    try {
      db.prepare(
        `INSERT INTO assignments (employee_id, brand_id, process_id, is_primary)
         VALUES (?, ?, ?, 1)`
      ).run(Number(employee_id), Number(brand_id), Number(process_id));
      res.status(201).json({ ok: true });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/assignments/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid assignment id.' });
      return;
    }
    db.prepare('DELETE FROM assignments WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- CRUD: Leaves & Availability Changes ---
  app.post('/api/leaves', (req: Request, res: Response) => {
    const { employee_id, start_date, end_date, leave_type, status, reason, month } = req.body || {};
    const empId = Number(employee_id);
    if (!Number.isInteger(empId) || empId <= 0 || !isValidDate(start_date) || !isValidDate(end_date)) {
      res.status(400).json({ error: 'Valid employee_id, start_date, and end_date are required.' });
      return;
    }
    if (end_date < start_date) {
      res.status(400).json({ error: 'end_date cannot be before start_date.' });
      return;
    }
    const lType = VALID_LEAVE_TYPES.has(leave_type) ? leave_type : 'planned_leave';
    const lStatus = VALID_LEAVE_STATUSES.has(status) ? status : 'approved';

    const insertRes = db
      .prepare(
        `INSERT INTO leaves (employee_id, start_date, end_date, leave_type, status, reason)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(empId, start_date, end_date, lType, lStatus, String(reason || ''));

    // Immediately reflect approved leave into existing roster entries for affected month(s)
    if (lStatus === 'approved') {
      const targetMonth = isValidMonth(month) ? month : start_date.slice(0, 7);
      const entryStatus: RosterStatus = lType === 'comp_off' ? 'CO' : 'L';
      const days = getDaysInMonth(targetMonth);
      const stmt = db.prepare(
        `UPDATE roster_entries
         SET status = ?, backup_for_brand_id = NULL, backup_for_process_id = NULL, notes = ?
         WHERE date = ? AND employee_id = ?`
      );
      for (const d of days) {
        if (d >= start_date && d <= end_date) {
          stmt.run(entryStatus, String(reason || 'Approved leave'), d, empId);
        }
      }
    }

    res.status(201).json({ id: Number(insertRes.lastInsertRowid) });
  });

  app.patch('/api/leaves/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!Number.isInteger(id) || id <= 0 || !VALID_LEAVE_STATUSES.has(status)) {
      res.status(400).json({ error: 'Valid leave id and status are required.' });
      return;
    }

    const leave = db.prepare('SELECT * FROM leaves WHERE id = ?').get(id) as
      | {
          id: number;
          employee_id: number;
          start_date: string;
          end_date: string;
          leave_type: string;
          reason: string;
        }
      | undefined;

    if (!leave) {
      res.status(404).json({ error: 'Leave record not found.' });
      return;
    }

    db.prepare('UPDATE leaves SET status = ? WHERE id = ?').run(status, id);

    // Sync roster entries across affected dates
    const affectedMonth = leave.start_date.slice(0, 7);
    const days = getDaysInMonth(affectedMonth);
    if (status === 'approved') {
      const entryStatus: RosterStatus = leave.leave_type === 'comp_off' ? 'CO' : 'L';
      const stmt = db.prepare(
        `UPDATE roster_entries
         SET status = ?, backup_for_brand_id = NULL, backup_for_process_id = NULL, notes = ?
         WHERE date = ? AND employee_id = ?`
      );
      for (const d of days) {
        if (d >= leave.start_date && d <= leave.end_date) {
          stmt.run(entryStatus, leave.reason || 'Approved leave', d, leave.employee_id);
        }
      }
    } else if (status === 'cancelled') {
      const stmt = db.prepare(
        `UPDATE roster_entries
         SET status = 'W', is_manual_override = 0, notes = 'Restored after leave cancellation'
         WHERE date = ? AND employee_id = ? AND status IN ('L', 'CO')`
      );
      for (const d of days) {
        if (d >= leave.start_date && d <= leave.end_date) {
          stmt.run(d, leave.employee_id);
        }
      }
    }

    res.json({ ok: true });
  });

  // --- CRUD: Public Holidays ---
  app.post('/api/holidays', (req: Request, res: Response) => {
    const { date, name } = req.body || {};
    if (!isValidDate(date) || !name) {
      res.status(400).json({ error: 'Valid date (YYYY-MM-DD) and name are required.' });
      return;
    }
    try {
      const result = db
        .prepare('INSERT INTO public_holidays (date, name) VALUES (?, ?)')
        .run(date, String(name).trim());
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/holidays/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid holiday id.' });
      return;
    }
    db.prepare('DELETE FROM public_holidays WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Pods & Processes CRUD ---
  app.post('/api/pods', (req: Request, res: Response) => {
    const { name, description } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Pod name is required.' });
      return;
    }
    try {
      const result = db
        .prepare('INSERT INTO pods (name, description) VALUES (?, ?)')
        .run(String(name).trim(), String(description || ''));
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/processes', (req: Request, res: Response) => {
    const { code, name, description } = req.body || {};
    if (!code || !name) {
      res.status(400).json({ error: 'Process code and name are required.' });
      return;
    }
    try {
      const result = db
        .prepare('INSERT INTO processes (code, name, description) VALUES (?, ?, ?)')
        .run(String(code).trim().toUpperCase(), String(name).trim(), String(description || ''));
      res.status(201).json({ id: Number(result.lastInsertRowid) });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- CRUD: Company Register Events ---
  app.get('/api/events', (_req: Request, res: Response) => {
    const events = db
      .prepare(
        `SELECT ce.*, p.name as pod_name, b.name as brand_name, e.name as employee_name
         FROM company_events ce
         LEFT JOIN pods p ON p.id = ce.pod_id
         LEFT JOIN brands b ON b.id = ce.brand_id
         LEFT JOIN employees e ON e.id = ce.employee_id
         ORDER BY ce.event_date DESC, ce.id DESC`
      )
      .all();
    res.json({ events });
  });

  app.post('/api/events', (req: Request, res: Response) => {
    const {
      event_date,
      category,
      severity,
      status,
      title,
      description,
      pod_id,
      brand_id,
      employee_id,
      owner_name,
    } = req.body || {};

    if (!isValidDate(event_date) || !title || !String(title).trim()) {
      res.status(400).json({ error: 'Valid event_date (YYYY-MM-DD) and title are required.' });
      return;
    }

    const cleanCat = VALID_EVENT_CATEGORIES.has(category) ? category : 'operations';
    const cleanSev = VALID_EVENT_SEVERITIES.has(severity) ? severity : 'info';
    const cleanStatus = VALID_EVENT_STATUSES.has(status) ? status : 'open';

    const result = db
      .prepare(
        `INSERT INTO company_events (
           event_date, category, severity, status, title, description,
           pod_id, brand_id, employee_id, owner_name, source
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')`
      )
      .run(
        event_date,
        cleanCat,
        cleanSev,
        cleanStatus,
        String(title).trim(),
        String(description || '').trim(),
        pod_id ? Number(pod_id) : null,
        brand_id ? Number(brand_id) : null,
        employee_id ? Number(employee_id) : null,
        String(owner_name || 'Ops Manager').trim()
      );

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.patch('/api/events/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid event id.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM company_events WHERE id = ?').get(id) as
      | {
          id: number;
          event_date: string;
          category: EventCategory;
          severity: EventSeverity;
          status: EventStatus;
          title: string;
          description: string;
          owner_name: string;
        }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    const { event_date, category, severity, status, title, description, owner_name } = req.body || {};
    const cleanDate = isValidDate(event_date) ? event_date : existing.event_date;
    const cleanCat = VALID_EVENT_CATEGORIES.has(category) ? category : existing.category;
    const cleanSev = VALID_EVENT_SEVERITIES.has(severity) ? severity : existing.severity;
    const cleanStatus = VALID_EVENT_STATUSES.has(status) ? status : existing.status;
    const cleanTitle = title && String(title).trim() ? String(title).trim() : existing.title;
    const cleanDesc = description !== undefined ? String(description).trim() : existing.description;
    const cleanOwner = owner_name && String(owner_name).trim() ? String(owner_name).trim() : existing.owner_name;

    db.prepare(
      `UPDATE company_events
       SET event_date = ?, category = ?, severity = ?, status = ?, title = ?, description = ?, owner_name = ?
       WHERE id = ?`
    ).run(cleanDate, cleanCat, cleanSev, cleanStatus, cleanTitle, cleanDesc, cleanOwner, id);

    res.json({ ok: true });
  });

  app.delete('/api/events/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid event id.' });
      return;
    }
    db.prepare('DELETE FROM company_events WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- AI Conflict Summary & Roster Assistant Chat ---
  app.use('/api/ai', checkAiRateLimit);

  app.post('/api/ai/conflict-summary', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    try {
      const result = await generateConflictSummary(db, month);
      res.json(result);
    } catch (err: unknown) {
      const message = redactSensitiveOutput(
        (err as Error)?.message || 'Failed to generate AI conflict summary.'
      );
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const history = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    if (!question) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    if (question.length > 1000) {
      res.status(400).json({ error: 'Question is too long (maximum 1000 characters).' });
      return;
    }

    try {
      const safeHistory = history
        .filter(
          (h: unknown): h is { role: 'user' | 'assistant'; text: string } =>
            Boolean(h) &&
            typeof h === 'object' &&
            ((h as { role?: unknown }).role === 'user' ||
              (h as { role?: unknown }).role === 'assistant') &&
            typeof (h as { text?: unknown }).text === 'string'
        )
        .slice(-6)
        .map((h: { role: 'user' | 'assistant'; text: string }) => ({
          role: h.role,
          text: h.text.slice(0, 800),
        }));

      const result = await answerRosterQuestion(db, month, question, safeHistory);
      if (result.blocked) {
        logCompanyEvent(db, {
          event_date: new Date().toISOString().slice(0, 10),
          category: 'audit',
          severity: 'warning',
          status: 'open',
          title: 'AI Security Guard · Blocked Prompt Probe',
          description: `Blocked ${result.blockReason || 'policy'} probe in Roster Assistant.`,
          owner_name: 'System Guard',
          source: 'system',
        });
      }
      res.json({ answer: result.answer, month: result.month, blocked: Boolean(result.blocked) });
    } catch (err: unknown) {
      const message = redactSensitiveOutput(
        (err as Error)?.message || 'Failed to answer roster question.'
      );
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/swap-plan', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    const podId = req.body?.pod_id ? Number(req.body.pod_id) : null;
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    try {
      const result = await generateSwapPlan(db, month, podId);
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSensitiveOutput((err as Error)?.message || 'Failed to build swap plan.'),
      });
    }
  });

  app.post('/api/ai/parse-command', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!isValidMonth(month) || !command) {
      res.status(400).json({ error: 'Valid month and command text are required.' });
      return;
    }
    if (command.length > 500) {
      res.status(400).json({ error: 'Command is too long (maximum 500 characters).' });
      return;
    }
    try {
      const result = await parseNaturalCommand(db, month, command);
      if (result.blocked) {
        logCompanyEvent(db, {
          event_date: new Date().toISOString().slice(0, 10),
          category: 'audit',
          severity: 'warning',
          status: 'open',
          title: 'AI Security Guard · Blocked Command Probe',
          description: `Blocked ${result.blockReason || 'policy'} probe in NL Command Parser.`,
          owner_name: 'System Guard',
          source: 'system',
        });
      }
      res.json({
        action_type: result.action_type,
        summary: result.summary,
        confidence_note: result.confidence_note,
        leave_payload: result.leave_payload,
        rule_payload: result.rule_payload,
        holiday_payload: result.holiday_payload,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSensitiveOutput((err as Error)?.message || 'Failed to parse command.'),
      });
    }
  });

  app.post('/api/ai/fairness-audit', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    try {
      const result = await generateFairnessAudit(db, month);
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSensitiveOutput((err as Error)?.message || 'Failed to run fairness audit.'),
      });
    }
  });

  app.post('/api/ai/handover-digest', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    const podId = req.body?.pod_id ? Number(req.body.pod_id) : null;
    if (!isValidMonth(month)) {
      res.status(400).json({ error: 'Invalid month. Expected YYYY-MM.' });
      return;
    }
    try {
      const result = await generateHandoverDigest(db, month, podId);
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSensitiveOutput(
          (err as Error)?.message || 'Failed to generate handover digest.'
        ),
      });
    }
  });

  app.post('/api/ai/leave-impact', async (req: Request, res: Response) => {
    const month = typeof req.body?.month === 'string' ? req.body.month : '2026-12';
    const employeeId = Number(req.body?.employee_id);
    const startDate = req.body?.start_date;
    const endDate = req.body?.end_date;
    if (
      !isValidMonth(month) ||
      !Number.isInteger(employeeId) ||
      employeeId <= 0 ||
      !isValidDate(startDate) ||
      !isValidDate(endDate)
    ) {
      res.status(400).json({ error: 'Valid month, employee_id, start_date, and end_date are required.' });
      return;
    }
    try {
      const result = await simulateLeaveImpact(db, month, employeeId, startDate, endDate);
      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error: redactSensitiveOutput((err as Error)?.message || 'Failed to simulate leave impact.'),
      });
    }
  });

  // Vite dev middleware or static serving
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist'));
  if (isProd) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`CadenceOps server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
