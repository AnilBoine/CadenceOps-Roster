import { DatabaseSync } from 'node:sqlite';
import type {
  BackupSuggestion,
  BrandDailyCoverage,
  CalendarMode,
  ConflictItem,
  MonthlyRosterPayload,
  RosterMetrics,
  RosterStatus,
} from '../src/types.js';

export function getDaysInMonth(month: string): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) {
    throw new Error(`Invalid month format: ${month}. Expected YYYY-MM.`);
  }
  const year = Number(match[1]);
  const mon = Number(match[2]);
  const daysCount = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const days: string[] = [];
  for (let d = 1; d <= daysCount; d++) {
    days.push(`${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return days;
}

export function getWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function getRequiredStaffForDay(
  calendarMode: CalendarMode,
  minStaff: number,
  peakDays: number[],
  peakMinStaff: number,
  dateStr: string,
  holidaySet: Set<string>
): number {
  const weekday = getWeekday(dateStr);
  const isSunday = weekday === 0;
  const isHoliday = holidaySet.has(dateStr);

  if (calendarMode === 'sundays_and_holidays_off' && (isSunday || isHoliday)) {
    return 0;
  }
  if (calendarMode === 'except_public_holidays' && isHoliday) {
    return 0;
  }
  if (peakDays.includes(weekday)) {
    return Math.max(minStaff, peakMinStaff);
  }
  return minStaff;
}

interface EmpRow {
  id: number;
  name: string;
  role: string;
  pod_id: number;
  pod_name: string;
  preferred_weekly_off: number;
  max_working_days_per_week: number;
  skills_json: string;
  active: number;
}

interface RuleRow {
  id: number;
  brand_id: number;
  brand_name: string;
  pod_id: number;
  pod_name: string;
  process_id: number;
  process_code: string;
  process_name: string;
  calendar_mode: CalendarMode;
  min_staff: number;
  peak_days_json: string;
  peak_min_staff: number;
}

interface AssignRow {
  employee_id: number;
  brand_id: number;
  process_id: number;
  is_primary: number;
}

interface LeaveRow {
  id: number;
  employee_id: number;
  start_date: string;
  end_date: string;
  leave_type: string;
  status: string;
  reason: string;
}

interface RosterEntryRow {
  id: number;
  month: string;
  date: string;
  employee_id: number;
  status: RosterStatus;
  backup_for_brand_id: number | null;
  backup_for_brand_name: string | null;
  backup_for_process_id: number | null;
  backup_for_process_code: string | null;
  is_manual_override: number;
  notes: string;
}

export function generateMonthlyRoster(
  db: DatabaseSync,
  month: string,
  preserveManualOverrides = true
): MonthlyRosterPayload {
  const days = getDaysInMonth(month);
  const firstDay = days[0];
  const lastDay = days[days.length - 1];

  const employees = db
    .prepare(
      `SELECT e.*, p.name as pod_name
       FROM employees e
       JOIN pods p ON p.id = e.pod_id
       WHERE e.active = 1
       ORDER BY p.id, e.role DESC, e.name`
    )
    .all() as unknown as EmpRow[];

  const rules = db
    .prepare(
      `SELECT r.*, b.name as brand_name, b.pod_id, p.name as pod_name,
              pr.code as process_code, pr.name as process_name
       FROM brand_process_rules r
       JOIN brands b ON b.id = r.brand_id
       JOIN pods p ON p.id = b.pod_id
       JOIN processes pr ON pr.id = r.process_id`
    )
    .all() as unknown as RuleRow[];

  const assignments = db
    .prepare('SELECT employee_id, brand_id, process_id, is_primary FROM assignments')
    .all() as unknown as AssignRow[];

  const holidays = db
    .prepare('SELECT date FROM public_holidays WHERE date >= ? AND date <= ?')
    .all(firstDay, lastDay) as unknown as { date: string }[];
  const holidaySet = new Set(holidays.map((h) => h.date));

  const leaves = db
    .prepare(
      `SELECT * FROM leaves
       WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`
    )
    .all(lastDay, firstDay) as unknown as LeaveRow[];

  // Preserve manual locks if requested
  const manualMap = new Map<string, RosterEntryRow>();
  if (preserveManualOverrides) {
    const existing = db
      .prepare(
        `SELECT * FROM roster_entries WHERE month = ? AND is_manual_override = 1`
      )
      .all(month) as unknown as RosterEntryRow[];
    for (const row of existing) {
      manualMap.set(`${row.date}:${row.employee_id}`, row);
    }
  }

  // Group assignments by employee and by (brand, process)
  const empAssigns = new Map<number, AssignRow[]>();
  const ruleAssigns = new Map<string, number[]>();
  for (const a of assignments) {
    if (!empAssigns.has(a.employee_id)) empAssigns.set(a.employee_id, []);
    empAssigns.get(a.employee_id)!.push(a);

    const key = `${a.brand_id}:${a.process_id}`;
    if (!ruleAssigns.has(key)) ruleAssigns.set(key, []);
    ruleAssigns.get(key)!.push(a.employee_id);
  }

  const ruleMap = new Map<string, RuleRow>();
  for (const r of rules) {
    ruleMap.set(`${r.brand_id}:${r.process_id}`, r);
  }

  // Helper: check leave on date
  const getLeaveOnDate = (empId: number, dateStr: string): LeaveRow | undefined =>
    leaves.find(
      (l) => l.employee_id === empId && l.start_date <= dateStr && l.end_date >= dateStr
    );

  // Pre-build day-by-day status matrix: status[date][empId]
  const plan = new Map<string, {
    status: RosterStatus;
    backup_for_brand_id: number | null;
    backup_for_process_id: number | null;
    is_manual_override: number;
    notes: string;
  }>();

  // Pass 1: Hard constraints (Manual overrides, Approved Leaves/Comp-Offs, Public Holidays)
  for (const dateStr of days) {
    const isHoliday = holidaySet.has(dateStr);
    for (const emp of employees) {
      const key = `${dateStr}:${emp.id}`;
      const manual = manualMap.get(key);
      if (manual) {
        plan.set(key, {
          status: manual.status,
          backup_for_brand_id: manual.backup_for_brand_id,
          backup_for_process_id: manual.backup_for_process_id,
          is_manual_override: 1,
          notes: manual.notes || 'Manual override preserved',
        });
        continue;
      }

      const leave = getLeaveOnDate(emp.id, dateStr);
      if (leave) {
        plan.set(key, {
          status: leave.leave_type === 'comp_off' ? 'CO' : 'L',
          backup_for_brand_id: null,
          backup_for_process_id: null,
          is_manual_override: 0,
          notes: leave.reason || 'Approved absence',
        });
        continue;
      }

      // Check if ALL assigned processes for this employee are closed on this public holiday
      const myAssigns = empAssigns.get(emp.id) || [];
      if (isHoliday) {
        const needsHolidayWork = myAssigns.some((a) => {
          const r = ruleMap.get(`${a.brand_id}:${a.process_id}`);
          return r && r.calendar_mode === '365_days';
        });
        if (!needsHolidayWork) {
          plan.set(key, {
            status: 'PH',
            backup_for_brand_id: null,
            backup_for_process_id: null,
            is_manual_override: 0,
            notes: 'Public holiday off per assigned brand calendars',
          });
          continue;
        }
      }

      // Default provisional status = 'W'
      plan.set(key, {
        status: 'W',
        backup_for_brand_id: null,
        backup_for_process_id: null,
        is_manual_override: 0,
        notes: '',
      });
    }
  }

  // Pass 2: Assign fair Weekly Offs (1 per calendar week chunk, prioritizing coverage first, then preference)
  // Group month days into week buckets (7-day windows)
  const weeks: string[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  for (const emp of employees) {
    const myAssigns = empAssigns.get(emp.id) || [];
    for (const weekDays of weeks) {
      if (weekDays.length < 4) continue; // Partial trailing days (<4 days) don't force an extra WO if week already had one

      // If employee already has a WO, L, CO, or PH in this week, check if they already have rest
      const alreadyHasWO = weekDays.some((d) => plan.get(`${d}:${emp.id}`)?.status === 'WO');
      if (alreadyHasWO) continue;

      // Evaluate each candidate day in this week for placing a WO
      let bestDay: string | null = null;
      let bestScore = -Infinity;

      for (const d of weekDays) {
        const cell = plan.get(`${d}:${emp.id}`)!;
        if (cell.is_manual_override || cell.status !== 'W') continue;

        const wd = getWeekday(d);
        let score = 0;

        // Preference bonus
        if (wd === emp.preferred_weekly_off) {
          score += 50;
        } else if (wd === 0) {
          score += 10;
        }

        // Coverage impact check: how many required brand-processes would drop below min_staff if emp takes WO on day d?
        let uncoveredImpact = 0;
        let zeroReqDay = true;
        for (const a of myAssigns) {
          const r = ruleMap.get(`${a.brand_id}:${a.process_id}`);
          if (!r) continue;
          const peakDays: number[] = JSON.parse(r.peak_days_json || '[]');
          const req = getRequiredStaffForDay(
            r.calendar_mode,
            r.min_staff,
            peakDays,
            r.peak_min_staff,
            d,
            holidaySet
          );
          if (req > 0) {
            zeroReqDay = false;
            const teamIds = ruleAssigns.get(`${a.brand_id}:${a.process_id}`) || [];
            const availableWithoutMe = teamIds.filter((tid) => {
              if (tid === emp.id) return false;
              const s = plan.get(`${d}:${tid}`)?.status;
              return s === 'W' || s === 'BK';
            }).length;
            if (availableWithoutMe < req) {
              uncoveredImpact += 1;
            }
          }
        }

        if (zeroReqDay) {
          score += 200; // Clean non-operating day (e.g. Sunday on Sundays-off brand)
        } else if (uncoveredImpact === 0) {
          score += 120; // Teammates cover required staffing!
        } else {
          score -= uncoveredImpact * 100; // Causes a coverage gap on single-resource or tight day
        }

        if (score > bestScore) {
          bestScore = score;
          bestDay = d;
        }
      }

      if (bestDay) {
        const cell = plan.get(`${bestDay}:${emp.id}`)!;
        const isPref = getWeekday(bestDay) === emp.preferred_weekly_off;
        cell.status = 'WO';
        cell.notes = isPref
          ? 'Scheduled weekly off (matches preference)'
          : 'Weekly off adjusted to protect mandatory client coverage';
      }
    }
  }

  // Persist into DB
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM roster_entries WHERE month = ?').run(month);
    const insertEntry = db.prepare(`
      INSERT INTO roster_entries (
        month, date, employee_id, status, backup_for_brand_id,
        backup_for_process_id, is_manual_override, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const dateStr of days) {
      for (const emp of employees) {
        const cell = plan.get(`${dateStr}:${emp.id}`)!;
        insertEntry.run(
          month,
          dateStr,
          emp.id,
          cell.status,
          cell.backup_for_brand_id,
          cell.backup_for_process_id,
          cell.is_manual_override,
          cell.notes
        );
      }
    }

    db.prepare(`
      INSERT INTO roster_runs (month, generated_at, published)
      VALUES (?, datetime('now'), 0)
      ON CONFLICT(month) DO UPDATE SET generated_at = datetime('now')
    `).run(month);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return getMonthlyRoster(db, month);
}

export function getMonthlyRoster(db: DatabaseSync, month: string): MonthlyRosterPayload {
  const days = getDaysInMonth(month);
  const firstDay = days[0];
  const lastDay = days[days.length - 1];

  const runRow = db
    .prepare('SELECT generated_at FROM roster_runs WHERE month = ?')
    .get(month) as { generated_at: string } | undefined;

  let entries = db
    .prepare(
      `SELECT re.*, b.name as backup_for_brand_name, pr.code as backup_for_process_code
       FROM roster_entries re
       LEFT JOIN brands b ON b.id = re.backup_for_brand_id
       LEFT JOIN processes pr ON pr.id = re.backup_for_process_id
       WHERE re.month = ?
       ORDER BY re.date, re.employee_id`
    )
    .all(month) as unknown as RosterEntryRow[];

  // Auto-generate initial roster if this month hasn't been generated yet
  if (entries.length === 0) {
    return generateMonthlyRoster(db, month, false);
  }

  const employees = db
    .prepare(
      `SELECT e.*, p.name as pod_name
       FROM employees e
       JOIN pods p ON p.id = e.pod_id
       WHERE e.active = 1
       ORDER BY p.id, e.role DESC, e.name`
    )
    .all() as unknown as EmpRow[];

  const rules = db
    .prepare(
      `SELECT r.*, b.name as brand_name, b.pod_id, p.name as pod_name,
              pr.code as process_code, pr.name as process_name
       FROM brand_process_rules r
       JOIN brands b ON b.id = r.brand_id
       JOIN pods p ON p.id = b.pod_id
       JOIN processes pr ON pr.id = r.process_id
       ORDER BY b.name, pr.id`
    )
    .all() as unknown as RuleRow[];

  const assignments = db
    .prepare('SELECT employee_id, brand_id, process_id, is_primary FROM assignments')
    .all() as unknown as AssignRow[];

  const holidays = db
    .prepare('SELECT date FROM public_holidays WHERE date >= ? AND date <= ?')
    .all(firstDay, lastDay) as unknown as { date: string }[];
  const holidaySet = new Set(holidays.map((h) => h.date));

  const leaves = db
    .prepare(
      `SELECT * FROM leaves
       WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`
    )
    .all(lastDay, firstDay) as unknown as LeaveRow[];

  // Index entries by date:empId
  const entryMap = new Map<string, RosterEntryRow>();
  for (const e of entries) {
    entryMap.set(`${e.date}:${e.employee_id}`, e);
  }

  // Index assignments by (brand, process) and by employee
  const ruleAssigns = new Map<string, number[]>();
  const empBrands = new Map<number, Set<string>>();
  for (const a of assignments) {
    const key = `${a.brand_id}:${a.process_id}`;
    if (!ruleAssigns.has(key)) ruleAssigns.set(key, []);
    ruleAssigns.get(key)!.push(a.employee_id);
  }

  // Map brand names per employee
  const brandNameMap = new Map<number, string>();
  for (const r of rules) brandNameMap.set(r.brand_id, r.brand_name);
  for (const a of assignments) {
    if (!empBrands.has(a.employee_id)) empBrands.set(a.employee_id, new Set());
    const bName = brandNameMap.get(a.brand_id);
    if (bName) empBrands.get(a.employee_id)!.add(bName);
  }

  // Compute employee brand load
  const empLoad = new Map<number, number>();
  for (const [eid, bSet] of empBrands.entries()) {
    empLoad.set(eid, bSet.size);
  }

  const coverage: BrandDailyCoverage[] = [];
  const conflicts: ConflictItem[] = [];
  let totalRequiredSlots = 0;
  let coveredSlots = 0;

  // Track multi-brand cascading impacts per (date, employee)
  const empGapBrandsOnDate = new Map<string, { emp: EmpRow; brands: Set<string>; status: RosterStatus }>();

  // Helper to suggest backups for a gap on a specific date & rule
  const buildBackupSuggestions = (dateStr: string, rule: RuleRow): BackupSuggestion[] => {
    const candidates: BackupSuggestion[] = [];
    for (const emp of employees) {
      const entry = entryMap.get(`${dateStr}:${emp.id}`);
      if (!entry) continue;
      // Exclude people on Leave or Comp-off
      if (entry.status === 'L' || entry.status === 'CO') continue;
      // Exclude people already assigned to this exact brand & process
      const assigned = ruleAssigns.get(`${rule.brand_id}:${rule.process_id}`) || [];
      if (assigned.includes(emp.id)) continue;

      const skills: string[] = JSON.parse(emp.skills_json || '[]');
      const hasSkill = skills.includes(rule.process_code);
      if (!hasSkill) continue;

      const samePod = emp.pod_id === rule.pod_id;
      const load = empLoad.get(emp.id) || 0;
      const isFloat = load === 0;
      const isPodLead = emp.role === 'pod_lead';

      // Prioritize same-pod float/lead or light-load working/WO specialists
      let reason = '';
      if (isFloat && samePod && entry.status === 'W') {
        reason = `Available ${rule.pod_name} float specialist (${rule.process_code} certified)`;
      } else if (isPodLead && samePod) {
        reason = `${rule.pod_name} Lead escalation cover`;
      } else if (samePod && entry.status === 'W') {
        reason = `Working in ${rule.pod_name} (${load} brand${load === 1 ? '' : 's'})`;
      } else if (samePod && (entry.status === 'WO' || entry.status === 'PH')) {
        reason = `${rule.pod_name} specialist (currently ${entry.status}; swap needed)`;
      } else if (isFloat) {
        reason = `Cross-pod float specialist from ${emp.pod_name}`;
      } else {
        continue;
      }

      candidates.push({
        employee_id: emp.id,
        employee_name: emp.name,
        pod_name: emp.pod_name,
        same_pod: samePod,
        has_skill: hasSkill,
        current_status: entry.status,
        current_brand_count: load,
        match_reason: reason,
      });
    }

    candidates.sort((a, b) => {
      const score = (c: BackupSuggestion) =>
        (c.same_pod ? 100 : 0) +
        (c.current_brand_count === 0 ? 50 : 0) +
        (c.current_status === 'W' ? 30 : 0) -
        c.current_brand_count * 10;
      return score(b) - score(a);
    });

    return candidates.slice(0, 4);
  };

  // Validate daily coverage for every brand-process rule
  for (const dateStr of days) {
    for (const rule of rules) {
      const peakDays: number[] = JSON.parse(rule.peak_days_json || '[]');
      const required = getRequiredStaffForDay(
        rule.calendar_mode,
        rule.min_staff,
        peakDays,
        rule.peak_min_staff,
        dateStr,
        holidaySet
      );

      const assignedIds = ruleAssigns.get(`${rule.brand_id}:${rule.process_id}`) || [];
      const workingIds: number[] = [];
      const backupIds: number[] = [];

      for (const eid of assignedIds) {
        const entry = entryMap.get(`${dateStr}:${eid}`);
        if (entry && entry.status === 'W') {
          workingIds.push(eid);
        }
      }

      // Check explicit backup assignments for this brand & process on this date
      for (const emp of employees) {
        const entry = entryMap.get(`${dateStr}:${emp.id}`);
        if (
          entry &&
          (entry.status === 'BK' || entry.status === 'W') &&
          entry.backup_for_brand_id === rule.brand_id &&
          (entry.backup_for_process_id === null || entry.backup_for_process_id === rule.process_id)
        ) {
          if (!workingIds.includes(emp.id)) {
            backupIds.push(emp.id);
          }
        }
      }

      const actual = workingIds.length + backupIds.length;
      const status: 'covered' | 'understaffed' | 'off_day' =
        required === 0 ? 'off_day' : actual >= required ? 'covered' : 'understaffed';

      if (required > 0) {
        totalRequiredSlots += 1;
        if (actual >= required) {
          coveredSlots += 1;
        }
      }

      coverage.push({
        date: dateStr,
        brand_id: rule.brand_id,
        brand_name: rule.brand_name,
        pod_id: rule.pod_id,
        pod_name: rule.pod_name,
        process_id: rule.process_id,
        process_code: rule.process_code,
        process_name: rule.process_name,
        calendar_mode: rule.calendar_mode,
        required,
        actual,
        status,
        assigned_employee_ids: assignedIds,
        working_employee_ids: workingIds,
        backup_employee_ids: backupIds,
      });

      if (status === 'understaffed') {
        const isSingleResource = assignedIds.length <= 1;
        const primaryEmp = assignedIds.length > 0
          ? employees.find((e) => e.id === assignedIds[0])
          : undefined;
        const primaryEntry = primaryEmp
          ? entryMap.get(`${dateStr}:${primaryEmp.id}`)
          : undefined;

        const offReason =
          primaryEntry?.status === 'L'
            ? 'approved leave'
            : primaryEntry?.status === 'CO'
            ? 'approved comp-off'
            : primaryEntry?.status === 'WO'
            ? 'weekly off'
            : primaryEntry?.status === 'PH'
            ? 'public holiday'
            : 'unavailability';

        // Record for multi-brand cascade detection
        for (const eid of assignedIds) {
          const entry = entryMap.get(`${dateStr}:${eid}`);
          if (entry && entry.status !== 'W') {
            const empObj = employees.find((e) => e.id === eid);
            if (empObj) {
              const gKey = `${dateStr}:${eid}`;
              if (!empGapBrandsOnDate.has(gKey)) {
                empGapBrandsOnDate.set(gKey, { emp: empObj, brands: new Set(), status: entry.status });
              }
              empGapBrandsOnDate.get(gKey)!.brands.add(rule.brand_name);
            }
          }
        }

        const suggestions = buildBackupSuggestions(dateStr, rule);

        conflicts.push({
          id: `gap:${dateStr}:${rule.brand_id}:${rule.process_id}`,
          severity: 'critical',
          category: isSingleResource ? 'single_resource_gap' : 'insufficient_staffing',
          date: dateStr,
          brand_id: rule.brand_id,
          brand_name: rule.brand_name,
          process_id: rule.process_id,
          process_code: rule.process_code,
          employee_id: primaryEmp?.id ?? null,
          employee_name: primaryEmp?.name ?? null,
          title: isSingleResource
            ? `${rule.brand_name} (${rule.process_code}) uncovered`
            : `${rule.brand_name} (${rule.process_code}) understaffed (${actual}/${required})`,
          explanation: isSingleResource
            ? primaryEmp
              ? `Dedicated specialist ${primaryEmp.name} is on ${offReason} (${primaryEntry?.status}), leaving ${rule.brand_name} ${rule.process_code} with 0/${required} coverage.`
              : `No employee is currently assigned to ${rule.brand_name} (${rule.process_code}).`
            : `Required staffing is ${required}, but only ${actual} assigned specialist(s) are working on ${dateStr}.`,
          suggested_backups: suggestions,
        });
      }
    }
  }

  // Detect Multi-Brand Cascading Gaps + Preference Overrides + Consecutive Workdays
  for (const [key, info] of empGapBrandsOnDate.entries()) {
    if (info.brands.size > 1) {
      const [dateStr] = key.split(':');
      const brandList = Array.from(info.brands);
      conflicts.push({
        id: `cascade:${dateStr}:${info.emp.id}`,
        severity: 'critical',
        category: 'multi_brand_cascade',
        date: dateStr,
        brand_id: null,
        brand_name: brandList.join(' + '),
        process_id: null,
        process_code: null,
        employee_id: info.emp.id,
        employee_name: info.emp.name,
        title: `Multi-brand cascade: ${info.emp.name} (${brandList.length} brands)`,
        explanation: `${info.emp.name}'s ${info.status} on ${dateStr} leaves ${brandList.join(' and ')} simultaneously uncovered.`,
        affected_brands: brandList,
        suggested_backups: [],
      });
    }
  }

  // Check consecutive working days (> 6 consecutive W/BK days) & preference mismatches
  for (const emp of employees) {
    let consecutive = 0;
    let prefViolations = 0;
    let firstPrefViolationDate = '';

    for (const dateStr of days) {
      const entry = entryMap.get(`${dateStr}:${emp.id}`);
      if (!entry) continue;

      if (entry.status === 'W' || entry.status === 'BK') {
        consecutive += 1;
        if (consecutive > emp.max_working_days_per_week) {
          conflicts.push({
            id: `consec:${dateStr}:${emp.id}`,
            severity: 'warning',
            category: 'consecutive_days_exceeded',
            date: dateStr,
            brand_id: null,
            brand_name: null,
            process_id: null,
            process_code: null,
            employee_id: emp.id,
            employee_name: emp.name,
            title: `${emp.name} exceeds ${emp.max_working_days_per_week} consecutive workdays`,
            explanation: `${emp.name} is scheduled for ${consecutive} consecutive working days ending ${dateStr}. Assign a weekly off or backup cover.`,
            suggested_backups: [],
          });
        }
        if (getWeekday(dateStr) === emp.preferred_weekly_off) {
          prefViolations += 1;
          if (!firstPrefViolationDate) firstPrefViolationDate = dateStr;
        }
      } else {
        consecutive = 0;
      }

      // Leave conflict check if someone manually marked Working while approved leave exists
      const hasApprovedLeave = leaves.some(
        (l) => l.employee_id === emp.id && l.start_date <= dateStr && l.end_date >= dateStr
      );
      if (hasApprovedLeave && (entry.status === 'W' || entry.status === 'BK')) {
        conflicts.push({
          id: `leave_override:${dateStr}:${emp.id}`,
          severity: 'critical',
          category: 'insufficient_staffing',
          date: dateStr,
          brand_id: null,
          brand_name: null,
          process_id: null,
          process_code: null,
          employee_id: emp.id,
          employee_name: emp.name,
          title: `${emp.name} scheduled on approved leave date`,
          explanation: `${emp.name} has an approved leave on ${dateStr} but is currently marked ${entry.status}.`,
          suggested_backups: [],
        });
      }
    }

    if (prefViolations > 0 && firstPrefViolationDate) {
      const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      conflicts.push({
        id: `pref:${month}:${emp.id}`,
        severity: 'warning',
        category: 'preference_override',
        date: firstPrefViolationDate,
        brand_id: null,
        brand_name: null,
        process_id: null,
        process_code: null,
        employee_id: emp.id,
        employee_name: emp.name,
        title: `Weekly-off preference adjusted for ${emp.name}`,
        explanation: `Mandatory client coverage took priority over ${emp.name}'s preferred ${weekdayNames[emp.preferred_weekly_off]} off on ${prefViolations} occasion(s) this month.`,
        suggested_backups: [],
      });
    }
  }

  // Sort conflicts: critical first, then by date
  conflicts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.date.localeCompare(b.date);
  });

  // Count single-resource vs multi-resource brands
  const brandEmpSets = new Map<number, Set<number>>();
  for (const r of rules) {
    if (!brandEmpSets.has(r.brand_id)) brandEmpSets.set(r.brand_id, new Set());
  }
  for (const a of assignments) {
    if (!brandEmpSets.has(a.brand_id)) brandEmpSets.set(a.brand_id, new Set());
    brandEmpSets.get(a.brand_id)!.add(a.employee_id);
  }
  let singleResourceBrands = 0;
  let multiResourceBrands = 0;
  for (const empSet of brandEmpSets.values()) {
    if (empSet.size <= 1) singleResourceBrands += 1;
    else multiResourceBrands += 1;
  }

  const criticalConflicts = conflicts.filter((c) => c.severity === 'critical').length;
  const warningConflicts = conflicts.filter((c) => c.severity === 'warning').length;

  const metrics: RosterMetrics = {
    total_employees: employees.length,
    total_brands: brandEmpSets.size,
    total_required_slots: totalRequiredSlots,
    covered_slots: coveredSlots,
    coverage_rate:
      totalRequiredSlots > 0
        ? Math.round((coveredSlots / totalRequiredSlots) * 1000) / 10
        : 100,
    critical_conflicts: criticalConflicts,
    warning_conflicts: warningConflicts,
    single_resource_brands: singleResourceBrands,
    multi_resource_brands: multiResourceBrands,
  };

  return {
    month,
    days,
    generated_at: runRow?.generated_at ?? null,
    entries,
    coverage,
    conflicts,
    metrics,
  };
}
