import React, { useEffect, useMemo, useState } from 'react';
import { Download, Edit3, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import type {
  BootstrapPayload,
  MonthlyRosterPayload,
  RosterEntry,
  RosterStatus,
} from '../types';
import { api } from '../api';
import { PaginationBar } from './PaginationBar';

export type StakeholderView = 'company' | 'pod' | 'brand' | 'process' | 'employee';

interface RosterMatrixViewProps {
  roster: MonthlyRosterPayload;
  bootstrap: BootstrapPayload;
  stakeholderView: StakeholderView;
  onChangeStakeholderView: (v: StakeholderView) => void;
  focusId?: number | null;
  busy: boolean;
  canEditRoster?: boolean;
  onUpdateEntry: (payload: {
    month: string;
    date: string;
    employee_id: number;
    status: RosterStatus;
    backup_for_brand_id?: number | null;
    backup_for_process_id?: number | null;
    notes?: string;
  }) => Promise<void>;
}

const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getDayShort(dateStr: string): { dayNum: string; wd: string; isSun: boolean } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const idx = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { dayNum: String(d).padStart(2, '0'), wd: WEEKDAY_SHORT[idx], isSun: idx === 0 };
}

function statusCellClass(status: RosterStatus, isManual: boolean): string {
  const ring = isManual ? 'ring-1 ring-inset ring-blue-500/70' : '';
  switch (status) {
    case 'W':
      return `bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 ${ring}`;
    case 'BK':
      return `bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100 ${ring}`;
    case 'WO':
      return `bg-slate-100 text-slate-500 hover:bg-slate-200 ${ring}`;
    case 'L':
      return `bg-red-50 text-red-700 font-semibold hover:bg-red-100 ${ring}`;
    case 'CO':
      return `bg-amber-50 text-amber-800 font-semibold hover:bg-amber-100 ${ring}`;
    case 'PH':
      return `bg-indigo-50 text-indigo-700 hover:bg-indigo-100 ${ring}`;
    default:
      return 'bg-white text-slate-400';
  }
}

export const RosterMatrixView: React.FC<RosterMatrixViewProps> = ({
  roster,
  bootstrap,
  stakeholderView,
  onChangeStakeholderView,
  focusId,
  busy,
  canEditRoster = true,
  onUpdateEntry,
}) => {
  const [selectedPodId, setSelectedPodId] = useState<number>(bootstrap.pods[0]?.id ?? 1);
  const [companyPodFilter, setCompanyPodFilter] = useState<string>('ALL');
  const [empRoleStatusFilter, setEmpRoleStatusFilter] = useState<
    'all' | 'pod_lead' | 'specialist' | 'has_leave' | 'has_override'
  >('all');
  const [empSortBy, setEmpSortBy] = useState<
    'pod_role' | 'name_asc' | 'name_desc' | 'working_desc' | 'leaves_desc'
  >('pod_role');
  const [empPage, setEmpPage] = useState(1);
  const [empPageSize, setEmpPageSize] = useState(12);

  const [selectedProcessCode, setSelectedProcessCode] = useState<string>('ALL');
  const [covPodFilter, setCovPodFilter] = useState<string>('ALL');
  const [covStatusFilter, setCovStatusFilter] = useState<'all' | 'with_gaps' | 'fully_covered'>('all');
  const [covModeFilter, setCovModeFilter] = useState<string>('all');
  const [covSortBy, setCovSortBy] = useState<'gaps_desc' | 'brand_asc' | 'brand_desc' | 'process_asc'>(
    'gaps_desc'
  );
  const [covPage, setCovPage] = useState(1);
  const [covPageSize, setCovPageSize] = useState(15);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number>(
    focusId && stakeholderView === 'employee' ? focusId : bootstrap.employees[0]?.id ?? 1
  );
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setEmpPage(1);
  }, [
    stakeholderView,
    selectedPodId,
    companyPodFilter,
    empRoleStatusFilter,
    empSortBy,
    searchQuery,
    roster.month,
  ]);

  useEffect(() => {
    setCovPage(1);
  }, [
    stakeholderView,
    selectedProcessCode,
    covPodFilter,
    covStatusFilter,
    covModeFilter,
    covSortBy,
    searchQuery,
    roster.month,
  ]);

  // Cell editor modal state
  const [editingCell, setEditingCell] = useState<{
    date: string;
    employeeId: number;
    employeeName: string;
    currentEntry?: RosterEntry;
  } | null>(null);
  const [editStatus, setEditStatus] = useState<RosterStatus>('W');
  const [editBackupBrandId, setEditBackupBrandId] = useState<string>('');
  const [editBackupProcId, setEditBackupProcId] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of bootstrap.holidays) {
      map.set(h.date, h.name);
    }
    return map;
  }, [bootstrap.holidays]);

  const entryMap = useMemo(() => {
    const map = new Map<string, RosterEntry>();
    for (const e of roster.entries) {
      map.set(`${e.date}:${e.employee_id}`, e);
    }
    return map;
  }, [roster.entries]);

  const empAssignmentsMap = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const a of bootstrap.assignments) {
      if (!map.has(a.employee_id)) map.set(a.employee_id, []);
      map.get(a.employee_id)!.push(`${a.brand_name} (${a.process_code})`);
    }
    return map;
  }, [bootstrap.assignments]);

  const empStatsMap = useMemo(() => {
    const map = new Map<number, { working: number; leaves: number; overrides: number }>();
    for (const emp of bootstrap.employees) {
      map.set(emp.id, { working: 0, leaves: 0, overrides: 0 });
    }
    for (const d of roster.days) {
      for (const emp of bootstrap.employees) {
        const entry = entryMap.get(`${d}:${emp.id}`);
        if (!entry) continue;
        const stat = map.get(emp.id)!;
        if (entry.status === 'W' || entry.status === 'BK') stat.working += 1;
        if (entry.status === 'L' || entry.status === 'CO') stat.leaves += 1;
        if (entry.is_manual_override) stat.overrides += 1;
      }
    }
    return map;
  }, [bootstrap.employees, roster.days, entryMap]);

  const filteredEmployees = useMemo(() => {
    const list = bootstrap.employees.filter((emp) => {
      if (stakeholderView === 'pod' && emp.pod_id !== selectedPodId) return false;
      if (stakeholderView === 'company' && companyPodFilter !== 'ALL' && emp.pod_id !== Number(companyPodFilter)) {
        return false;
      }
      const stat = empStatsMap.get(emp.id) || { working: 0, leaves: 0, overrides: 0 };
      if (empRoleStatusFilter === 'pod_lead' && emp.role !== 'pod_lead') return false;
      if (empRoleStatusFilter === 'specialist' && emp.role === 'pod_lead') return false;
      if (empRoleStatusFilter === 'has_leave' && stat.leaves === 0) return false;
      if (empRoleStatusFilter === 'has_override' && stat.overrides === 0) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const assigns = (empAssignmentsMap.get(emp.id) || []).join(' ').toLowerCase();
        if (
          !emp.name.toLowerCase().includes(q) &&
          !(emp.pod_name || '').toLowerCase().includes(q) &&
          !assigns.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (empSortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (empSortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (empSortBy === 'working_desc') {
        const wa = empStatsMap.get(a.id)?.working ?? 0;
        const wb = empStatsMap.get(b.id)?.working ?? 0;
        return wb - wa || a.name.localeCompare(b.name);
      }
      if (empSortBy === 'leaves_desc') {
        const la = empStatsMap.get(a.id)?.leaves ?? 0;
        const lb = empStatsMap.get(b.id)?.leaves ?? 0;
        return lb - la || a.name.localeCompare(b.name);
      }
      // pod_role default
      const podCmp = (a.pod_name || '').localeCompare(b.pod_name || '');
      if (podCmp !== 0) return podCmp;
      if (a.role !== b.role) return a.role === 'pod_lead' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [
    bootstrap.employees,
    stakeholderView,
    selectedPodId,
    companyPodFilter,
    empRoleStatusFilter,
    empSortBy,
    searchQuery,
    empAssignmentsMap,
    empStatsMap,
  ]);

  const empTotalPages = Math.max(1, Math.ceil(filteredEmployees.length / empPageSize));
  const safeEmpPage = Math.min(empPage, empTotalPages);
  const paginatedEmployees = useMemo(() => {
    const startIdx = (safeEmpPage - 1) * empPageSize;
    return filteredEmployees.slice(startIdx, startIdx + empPageSize);
  }, [filteredEmployees, safeEmpPage, empPageSize]);

  // Brand-wise & Process-wise coverage rows
  const coverageRows = useMemo(() => {
    // Group coverage by (brand_id, process_id)
    const map = new Map<
      string,
      {
        brand_id: number;
        brand_name: string;
        pod_id: number;
        pod_name: string;
        process_id: number;
        process_code: string;
        process_name: string;
        calendar_mode: string;
        assignedNames: string[];
        byDate: Map<string, (typeof roster.coverage)[number]>;
        gapCount: number;
      }
    >();

    const empNameMap = new Map(bootstrap.employees.map((e) => [e.id, e.name]));

    for (const cov of roster.coverage) {
      if (stakeholderView === 'process' && selectedProcessCode !== 'ALL' && cov.process_code !== selectedProcessCode) {
        continue;
      }
      if (covPodFilter !== 'ALL' && cov.pod_id !== Number(covPodFilter)) {
        continue;
      }
      if (covModeFilter !== 'all' && cov.calendar_mode !== covModeFilter) {
        continue;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !cov.brand_name.toLowerCase().includes(q) &&
          !cov.process_code.toLowerCase().includes(q) &&
          !cov.pod_name.toLowerCase().includes(q)
        ) {
          continue;
        }
      }

      const key = `${cov.brand_id}:${cov.process_id}`;
      if (!map.has(key)) {
        map.set(key, {
          brand_id: cov.brand_id,
          brand_name: cov.brand_name,
          pod_id: cov.pod_id,
          pod_name: cov.pod_name,
          process_id: cov.process_id,
          process_code: cov.process_code,
          process_name: cov.process_name,
          calendar_mode: cov.calendar_mode,
          assignedNames: cov.assigned_employee_ids.map((id) => empNameMap.get(id) || `#${id}`),
          byDate: new Map(),
          gapCount: 0,
        });
      }
      const item = map.get(key)!;
      item.byDate.set(cov.date, cov);
      if (cov.status === 'understaffed') item.gapCount += 1;
    }

    let list = Array.from(map.values());
    if (covStatusFilter === 'with_gaps') {
      list = list.filter((r) => r.gapCount > 0);
    } else if (covStatusFilter === 'fully_covered') {
      list = list.filter((r) => r.gapCount === 0);
    }

    list.sort((a, b) => {
      if (covSortBy === 'brand_asc') return a.brand_name.localeCompare(b.brand_name) || a.process_code.localeCompare(b.process_code);
      if (covSortBy === 'brand_desc') return b.brand_name.localeCompare(a.brand_name) || a.process_code.localeCompare(b.process_code);
      if (covSortBy === 'process_asc') return a.process_code.localeCompare(b.process_code) || a.brand_name.localeCompare(b.brand_name);
      // default 'gaps_desc'
      return b.gapCount - a.gapCount || a.brand_name.localeCompare(b.brand_name);
    });
    return list;
  }, [
    roster.coverage,
    bootstrap.employees,
    stakeholderView,
    selectedProcessCode,
    covPodFilter,
    covModeFilter,
    covStatusFilter,
    covSortBy,
    searchQuery,
  ]);

  const covTotalPages = Math.max(1, Math.ceil(coverageRows.length / covPageSize));
  const safeCovPage = Math.min(covPage, covTotalPages);
  const paginatedCoverageRows = useMemo(() => {
    const startIdx = (safeCovPage - 1) * covPageSize;
    return coverageRows.slice(startIdx, startIdx + covPageSize);
  }, [coverageRows, safeCovPage, covPageSize]);

  const openEditor = (employeeId: number, employeeName: string, date: string) => {
    if (!canEditRoster) return;
    const existing = entryMap.get(`${date}:${employeeId}`);
    setEditingCell({ date, employeeId, employeeName, currentEntry: existing });
    setEditStatus(existing?.status || 'W');
    setEditBackupBrandId(existing?.backup_for_brand_id ? String(existing.backup_for_brand_id) : '');
    setEditBackupProcId(existing?.backup_for_process_id ? String(existing.backup_for_process_id) : '');
    setEditNotes(existing?.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell) return;
    await onUpdateEntry({
      month: roster.month,
      date: editingCell.date,
      employee_id: editingCell.employeeId,
      status: editStatus,
      backup_for_brand_id: editStatus === 'BK' && editBackupBrandId ? Number(editBackupBrandId) : null,
      backup_for_process_id: editStatus === 'BK' && editBackupProcId ? Number(editBackupProcId) : null,
      notes: editNotes,
    });
    setEditingCell(null);
  };

  const activeEmp = useMemo(
    () => bootstrap.employees.find((e) => e.id === selectedEmployeeId) || bootstrap.employees[0],
    [bootstrap.employees, selectedEmployeeId]
  );

  const activeEmpSummary = useMemo(() => {
    if (!activeEmp) return null;
    const counts = { W: 0, BK: 0, WO: 0, L: 0, CO: 0, PH: 0 };
    for (const d of roster.days) {
      const st = entryMap.get(`${d}:${activeEmp.id}`)?.status;
      if (st && st in counts) counts[st] += 1;
    }
    return counts;
  }, [activeEmp, roster.days, entryMap]);

  return (
    <div className="space-y-5">
      {/* Stakeholder View Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              ['company', 'Company-Wide'],
              ['pod', 'Pod-Wise'],
              ['brand', 'Brand-Wise'],
              ['process', 'Process-Wise'],
              ['employee', 'Employee-Wise'],
            ] as [StakeholderView, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeStakeholderView(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                stakeholderView === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {stakeholderView === 'company' && (
            <select
              aria-label="Filter by pod"
              value={companyPodFilter}
              onChange={(e) => setCompanyPodFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="ALL">All Pods</option>
              {bootstrap.pods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {stakeholderView === 'pod' && (
            <select
              aria-label="Select Operational Pod"
              value={selectedPodId}
              onChange={(e) => setSelectedPodId(Number(e.target.value))}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {bootstrap.pods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Lead: {p.lead_name || 'N/A'})
                </option>
              ))}
            </select>
          )}

          {(stakeholderView === 'company' || stakeholderView === 'pod') && (
            <>
              <select
                aria-label="Filter employee role or status"
                value={empRoleStatusFilter}
                onChange={(e) =>
                  setEmpRoleStatusFilter(
                    e.target.value as 'all' | 'pod_lead' | 'specialist' | 'has_leave' | 'has_override'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="all">All Roles & Statuses</option>
                <option value="pod_lead">Pod Leads Only</option>
                <option value="specialist">Specialists Only</option>
                <option value="has_leave">Has Leave / Comp-Off</option>
                <option value="has_override">Manual Overrides</option>
              </select>
              <select
                aria-label="Sort employees"
                value={empSortBy}
                onChange={(e) =>
                  setEmpSortBy(
                    e.target.value as 'pod_role' | 'name_asc' | 'name_desc' | 'working_desc' | 'leaves_desc'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="pod_role">Sort: Pod & Role</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
                <option value="name_desc">Sort: Name (Z–A)</option>
                <option value="working_desc">Sort: Working Days</option>
                <option value="leaves_desc">Sort: Leave Days</option>
              </select>
            </>
          )}

          {stakeholderView === 'process' && (
            <select
              aria-label="Filter Process"
              value={selectedProcessCode}
              onChange={(e) => setSelectedProcessCode(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="ALL">All Processes</option>
              {bootstrap.processes.map((pr) => (
                <option key={pr.id} value={pr.code}>
                  {pr.code} — {pr.name}
                </option>
              ))}
            </select>
          )}

          {(stakeholderView === 'brand' || stakeholderView === 'process') && (
            <>
              <select
                aria-label="Filter coverage by pod"
                value={covPodFilter}
                onChange={(e) => setCovPodFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="ALL">All Pods</option>
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter coverage status"
                value={covStatusFilter}
                onChange={(e) =>
                  setCovStatusFilter(e.target.value as 'all' | 'with_gaps' | 'fully_covered')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="all">All Coverage States</option>
                <option value="with_gaps">With Gaps Only</option>
                <option value="fully_covered">Fully Covered Only</option>
              </select>
              <select
                aria-label="Filter calendar mode"
                value={covModeFilter}
                onChange={(e) => setCovModeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="all">All Calendar Rules</option>
                <option value="365_days">365 Days</option>
                <option value="except_public_holidays">Excl. Public Holidays</option>
                <option value="sundays_and_holidays_off">Sundays & Holidays Off</option>
              </select>
              <select
                aria-label="Sort brand coverage"
                value={covSortBy}
                onChange={(e) =>
                  setCovSortBy(
                    e.target.value as 'gaps_desc' | 'brand_asc' | 'brand_desc' | 'process_asc'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="gaps_desc">Sort: Most Gaps</option>
                <option value="brand_asc">Sort: Brand (A–Z)</option>
                <option value="brand_desc">Sort: Brand (Z–A)</option>
                <option value="process_asc">Sort: Process Code</option>
              </select>
            </>
          )}

          {stakeholderView === 'employee' && (
            <select
              aria-label="Select Employee"
              value={activeEmp?.id ?? ''}
              onChange={(e) => setSelectedEmployeeId(Number(e.target.value))}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {bootstrap.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.pod_name})
                </option>
              ))}
            </select>
          )}

          {stakeholderView !== 'employee' && (
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                stakeholderView === 'brand' || stakeholderView === 'process'
                  ? 'Search brand, process, pod...'
                  : 'Search employee or brand...'
              }
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          )}

          <button
            type="button"
            onClick={() => void api.exportRosterCsv(roster.month)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <strong className="font-mono text-emerald-700">W</strong> Working
          </span>
          <span>
            <strong className="font-mono text-blue-700">BK</strong> Backup Cover
          </span>
          <span>
            <strong className="font-mono text-slate-600">WO</strong> Weekly Off
          </span>
          <span>
            <strong className="font-mono text-red-700">L</strong> Planned Leave
          </span>
          <span>
            <strong className="font-mono text-amber-700">CO</strong> Comp-Off
          </span>
          <span>
            <strong className="font-mono text-indigo-700">PH</strong> Public Holiday
          </span>
        </div>
        <span className="text-slate-500">
          {canEditRoster
            ? 'Click any employee day cell to manually override and validate impact'
            : 'Read-only roster access — schedule editing requires edit_roster permission'}
        </span>
      </div>

      {/* VIEW 1 & 2: Company-Wide & Pod-Wise Employee Matrix */}
      {(stakeholderView === 'company' || stakeholderView === 'pod') && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky left-0 z-20 bg-slate-50 text-left py-2.5 px-4 min-w-[230px] border-r border-slate-200 font-semibold text-slate-700">
                    Employee · Pod & Accounts
                  </th>
                  {roster.days.map((d) => {
                    const info = getDayShort(d);
                    const hol = holidayMap.get(d);
                    return (
                      <th
                        key={d}
                        title={hol ? `${d} (${hol})` : d}
                        className={`py-2 px-1 text-center font-mono tabular-nums min-w-[34px] border-r border-slate-100 ${
                          hol
                            ? 'bg-indigo-50 text-indigo-800'
                            : info.isSun
                            ? 'bg-slate-100 text-slate-700'
                            : 'text-slate-600'
                        }`}
                      >
                        <div className="text-[11px] font-semibold">{info.dayNum}</div>
                        <div className="text-[10px] text-slate-500">{hol ? 'PH' : info.wd}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedEmployees.length === 0 ? (
                  <tr>
                    <td
                      colSpan={roster.days.length + 1}
                      className="py-10 px-4 text-center text-xs text-slate-500"
                    >
                      No employees match the active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedEmployees.map((emp) => {
                  const assigns = empAssignmentsMap.get(emp.id) || [];
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 bg-white py-2 px-4 border-r border-slate-200 align-middle">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmployeeId(emp.id);
                              onChangeStakeholderView('employee');
                            }}
                            className="font-medium text-slate-900 hover:text-blue-700 text-left truncate"
                          >
                            {emp.name}
                          </button>
                          {emp.role === 'pod_lead' && (
                            <span className="text-[10px] font-semibold text-blue-700 shrink-0">
                              Lead
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[205px]">
                          {emp.pod_name}
                          {assigns.length > 0 ? ` · ${assigns.join(', ')}` : ' · Float / Escalation'}
                        </div>
                      </td>
                      {roster.days.map((d) => {
                        const entry = entryMap.get(`${d}:${emp.id}`);
                        const st = entry?.status || 'W';
                        const isManual = Boolean(entry?.is_manual_override);
                        return (
                          <td
                            key={d}
                            className="p-0.5 border-r border-slate-100 text-center align-middle"
                          >
                            <button
                              type="button"
                              onClick={() => openEditor(emp.id, emp.name, d)}
                              title={`${emp.name} · ${d}: ${st}${
                                entry?.backup_for_brand_name
                                  ? ` (Backup: ${entry.backup_for_brand_name})`
                                  : ''
                              }${entry?.notes ? ` — ${entry.notes}` : ''}`}
                              className={`w-full h-7 rounded-xs font-mono text-[11px] transition-colors cursor-pointer ${statusCellClass(
                                st,
                                isManual
                              )}`}
                            >
                              {st}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={filteredEmployees.length}
            page={safeEmpPage}
            pageSize={empPageSize}
            pageSizeOptions={[10, 12, 20, 50]}
            onPageChange={setEmpPage}
            onPageSizeChange={setEmpPageSize}
            itemLabel="employees"
          />
        </div>
      )}

      {/* VIEW 3 & 4: Brand-Wise & Process-Wise Coverage Matrix */}
      {(stakeholderView === 'brand' || stakeholderView === 'process') && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="sticky left-0 z-20 bg-slate-50 text-left py-2.5 px-4 min-w-[270px] border-r border-slate-200 font-semibold text-slate-700">
                    Brand · Process · Calendar Rule & Staff
                  </th>
                  {roster.days.map((d) => {
                    const info = getDayShort(d);
                    const hol = holidayMap.get(d);
                    return (
                      <th
                        key={d}
                        title={hol ? `${d} (${hol})` : d}
                        className={`py-2 px-1 text-center font-mono tabular-nums min-w-[36px] border-r border-slate-100 ${
                          hol
                            ? 'bg-indigo-50 text-indigo-800'
                            : info.isSun
                            ? 'bg-slate-100 text-slate-700'
                            : 'text-slate-600'
                        }`}
                      >
                        <div className="text-[11px] font-semibold">{info.dayNum}</div>
                        <div className="text-[10px] text-slate-500">{hol ? 'PH' : info.wd}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedCoverageRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={roster.days.length + 1}
                      className="py-10 px-4 text-center text-xs text-slate-500"
                    >
                      No brand-process rows match the active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedCoverageRows.map((row) => {
                  const isHighlighted = focusId && stakeholderView === 'brand' && row.brand_id === focusId;
                  const modeLabel =
                    row.calendar_mode === '365_days'
                      ? '365 Days'
                      : row.calendar_mode === 'except_public_holidays'
                      ? 'Excl. Holidays'
                      : 'Sun & Hol Off';
                  return (
                    <tr
                      key={`${row.brand_id}:${row.process_id}`}
                      className={isHighlighted ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'}
                    >
                      <td className="sticky left-0 z-10 bg-white py-2.5 px-4 border-r border-slate-200 align-middle">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 truncate">
                            {row.brand_name}{' '}
                            <span className="font-mono text-slate-600 font-normal">
                              / {row.process_code}
                            </span>
                          </span>
                          {row.gapCount > 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 shrink-0">
                              <AlertCircle className="w-3 h-3" />
                              {row.gapCount}d gap
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              OK
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[245px] mt-0.5">
                          {row.pod_name} · {modeLabel} ·{' '}
                          {row.assignedNames.length > 0 ? row.assignedNames.join(', ') : 'Unassigned'}
                        </div>
                      </td>
                      {roster.days.map((d) => {
                        const cell = row.byDate.get(d);
                        if (!cell || cell.status === 'off_day') {
                          return (
                            <td
                              key={d}
                              title={`${row.brand_name} ${row.process_code} · ${d}: Non-operating day`}
                              className="p-0.5 border-r border-slate-100 text-center"
                            >
                              <div className="h-7 flex items-center justify-center rounded-xs bg-slate-100 text-slate-400 font-mono text-[10px]">
                                —
                              </div>
                            </td>
                          );
                        }
                        const isGap = cell.status === 'understaffed';
                        return (
                          <td
                            key={d}
                            title={`${row.brand_name} ${row.process_code} · ${d}: ${cell.actual}/${cell.required} staff (${
                              isGap ? 'Coverage gap' : 'Covered'
                            })`}
                            className="p-0.5 border-r border-slate-100 text-center"
                          >
                            <div
                              className={`h-7 flex items-center justify-center rounded-xs font-mono tabular-nums text-[11px] ${
                                isGap
                                  ? 'bg-red-100 text-red-800 font-semibold'
                                  : cell.backup_employee_ids.length > 0
                                  ? 'bg-blue-50 text-blue-800 font-medium'
                                  : 'bg-emerald-50/70 text-emerald-800'
                              }`}
                            >
                              {cell.actual}/{cell.required}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={coverageRows.length}
            page={safeCovPage}
            pageSize={covPageSize}
            pageSizeOptions={[10, 15, 30, 50]}
            onPageChange={setCovPage}
            onPageSizeChange={setCovPageSize}
            itemLabel="brand-process rows"
          />
        </div>
      )}

      {/* VIEW 5: Employee-Wise Detailed Calendar */}
      {stakeholderView === 'employee' && activeEmp && activeEmpSummary && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{activeEmp.name}</h2>
              <p className="text-xs text-slate-500 mt-1">
                {activeEmp.pod_name} · {activeEmp.role === 'pod_lead' ? 'Pod Lead' : 'Operations Specialist'} · Shift{' '}
                <span className="font-mono">{activeEmp.shift_window}</span> · Preferred Off:{' '}
                {WEEKDAY_FULL[activeEmp.preferred_weekly_off]}
              </p>
              <p className="text-xs text-slate-700 mt-2">
                <span className="font-medium text-slate-500">Assigned Accounts:</span>{' '}
                {(empAssignmentsMap.get(activeEmp.id) || []).join(', ') ||
                  'Pod Float / Cross-Brand Escalation Pool'}
              </p>
            </div>
            <div className="flex flex-wrap gap-6 text-right">
              <div>
                <div className="text-xs text-slate-500">Working</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
                  {activeEmpSummary.W + activeEmpSummary.BK}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Weekly Off</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-700">
                  {activeEmpSummary.WO}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Holidays</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-indigo-700">
                  {activeEmpSummary.PH}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Leaves / CO</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-red-700">
                  {activeEmpSummary.L + activeEmpSummary.CO}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
            {roster.days.map((d) => {
              const info = getDayShort(d);
              const entry = entryMap.get(`${d}:${activeEmp.id}`);
              const st = entry?.status || 'W';
              const hol = holidayMap.get(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => openEditor(activeEmp.id, activeEmp.name, d)}
                  className={`p-3 rounded-md border text-left transition-colors ${
                    entry?.is_manual_override ? 'border-blue-400' : 'border-slate-200'
                  } ${statusCellClass(st, Boolean(entry?.is_manual_override))}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold">
                      {info.dayNum} {info.wd}
                    </span>
                    <span className="font-mono font-bold">{st}</span>
                  </div>
                  <div className="mt-1.5 text-[11px] opacity-90 truncate">
                    {entry?.backup_for_brand_name
                      ? `Backup: ${entry.backup_for_brand_name}`
                      : hol
                      ? hol
                      : entry?.notes || (st === 'W' ? 'Regular shift' : st === 'WO' ? 'Weekly off' : st)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Manual Schedule Override Modal */}
      {editingCell && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-cell-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-blue-700" />
                <h3 id="edit-cell-title" className="text-sm font-semibold text-slate-900">
                  Edit Schedule · {editingCell.employeeName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div className="text-xs text-slate-600">
                Date: <span className="font-mono font-semibold text-slate-900">{editingCell.date}</span>
                <span className="mx-2 text-slate-300">·</span>
                Current: <span className="font-mono font-semibold">{editingCell.currentEntry?.status || 'W'}</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Schedule Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as RosterStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  <option value="W">W — Regular Working Shift</option>
                  <option value="BK">BK — Backup Cover Assignment</option>
                  <option value="WO">WO — Weekly Off</option>
                  <option value="L">L — Planned Leave / Unavailable</option>
                  <option value="CO">CO — Approved Comp-Off</option>
                  <option value="PH">PH — Public Holiday Off</option>
                </select>
              </div>

              {editStatus === 'BK' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Backup For Brand
                    </label>
                    <select
                      required
                      value={editBackupBrandId}
                      onChange={(e) => setEditBackupBrandId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                    >
                      <option value="">Select brand...</option>
                      {bootstrap.brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Process (Optional)
                    </label>
                    <select
                      value={editBackupProcId}
                      onChange={(e) => setEditBackupProcId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                    >
                      <option value="">All brand processes</option>
                      {bootstrap.processes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Operational Note
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Reason for manual adjustment..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
                >
                  {busy ? 'Validating...' : 'Save & Validate Impact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
