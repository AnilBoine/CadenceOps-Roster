import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Download,
  Copy,
  Check,
  Plus,
  Trash2,
  Save,
  ExternalLink,
  AlertTriangle,
  ShieldAlert,
  Info,
} from 'lucide-react';
import type {
  BootstrapPayload,
  CompanyEvent,
  EventCategory,
  EventSeverity,
  EventStatus,
  LeaveStatus,
  MonthlyRosterPayload,
} from '../types';
import { PaginationBar } from './PaginationBar';

type RegisterSection = 'events' | 'employees' | 'brands' | 'leaves_holidays';

interface CompanyRegisterViewProps {
  bootstrap: BootstrapPayload;
  roster: MonthlyRosterPayload;
  month: string;
  busy: boolean;
  onCreateEvent: (payload: {
    event_date: string;
    category: EventCategory;
    severity: EventSeverity;
    status: EventStatus;
    title: string;
    description: string;
    pod_id?: number | null;
    brand_id?: number | null;
    employee_id?: number | null;
    owner_name: string;
  }) => Promise<void>;
  onUpdateEvent: (
    id: number,
    payload: {
      event_date?: string;
      category?: EventCategory;
      severity?: EventSeverity;
      status?: EventStatus;
      title?: string;
      description?: string;
      owner_name?: string;
    }
  ) => Promise<void>;
  onDeleteEvent: (id: number) => Promise<void>;
  onUpdateEmployee: (
    id: number,
    payload: {
      role?: string;
      pod_id?: number;
      preferred_weekly_off?: number;
      shift_window?: string;
    }
  ) => Promise<void>;
  onDeleteEmployee: (id: number) => Promise<void>;
  onUpdateBrand: (
    id: number,
    payload: {
      pod_id?: number;
      tier?: string;
      notes?: string;
    }
  ) => Promise<void>;
  onUpdateLeaveStatus: (id: number, status: LeaveStatus) => Promise<void>;
  onDeleteHoliday: (id: number) => Promise<void>;
  canManageRegister?: boolean;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const CATEGORY_LABELS: Record<EventCategory, string> = {
  operations: 'Operations',
  roster_change: 'Roster Change',
  client_escalation: 'Client Escalation',
  onboarding: 'Onboarding',
  sla_review: 'SLA Review',
  policy_update: 'Policy Update',
  audit: 'Audit',
};

function sanitizeCell(val: unknown): string {
  const s = String(val ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const escape = (v: unknown) => `"${sanitizeCell(v).replace(/"/g, '""')}"`;
  return [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ].join('\n');
}

function toTsv(headers: string[], rows: Array<Array<string | number>>): string {
  const clean = (v: unknown) => sanitizeCell(v).replace(/[\t\r\n]+/g, ' ');
  return [
    headers.map(clean).join('\t'),
    ...rows.map((r) => r.map(clean).join('\t')),
  ].join('\n');
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const CompanyRegisterView: React.FC<CompanyRegisterViewProps> = ({
  bootstrap,
  roster,
  month,
  busy,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
  onUpdateEmployee,
  onDeleteEmployee,
  onUpdateBrand,
  onUpdateLeaveStatus,
  onDeleteHoliday,
  canManageRegister = true,
}) => {
  const [section, setSection] = useState<RegisterSection>('events');
  const [copiedSheets, setCopiedSheets] = useState(false);

  // --- Events Register State ---
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [evDate, setEvDate] = useState(`${month}-18`);
  const [evCategory, setEvCategory] = useState<EventCategory>('operations');
  const [evSeverity, setEvSeverity] = useState<EventSeverity>('info');
  const [evStatus, setEvStatus] = useState<EventStatus>('open');
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evPodId, setEvPodId] = useState<string>('');
  const [evBrandId, setEvBrandId] = useState<string>('');
  const [evEmpId, setEvEmpId] = useState<string>('');
  const [evOwner, setEvOwner] = useState('Ops Manager');

  const [evSearch, setEvSearch] = useState('');
  const [evCatFilter, setEvCatFilter] = useState<'all' | EventCategory>('all');
  const [evSevFilter, setEvSevFilter] = useState<'all' | EventSeverity>('all');
  const [evStatusFilter, setEvStatusFilter] = useState<'all' | EventStatus>('all');
  const [evSort, setEvSort] = useState<'date_desc' | 'date_asc' | 'severity' | 'status'>('date_desc');
  const [evPage, setEvPage] = useState(1);
  const [evPageSize, setEvPageSize] = useState(10);

  // --- Employees Register State ---
  const [empSearch, setEmpSearch] = useState('');
  const [empPodFilter, setEmpPodFilter] = useState<string>('ALL');
  const [empRoleFilter, setEmpRoleFilter] = useState<'all' | 'pod_lead' | 'specialist'>('all');
  const [empSort, setEmpSort] = useState<'pod_role' | 'name_asc' | 'name_desc' | 'working_desc' | 'brands_desc'>('pod_role');
  const [empPage, setEmpPage] = useState(1);
  const [empPageSize, setEmpPageSize] = useState(10);
  const [empDrafts, setEmpDrafts] = useState<
    Record<number, { pod_id: number; role: string; preferred_weekly_off: number; shift_window: string }>
  >({});

  // --- Brands Register State ---
  const [brandSearch, setBrandSearch] = useState('');
  const [brandPodFilter, setBrandPodFilter] = useState<string>('ALL');
  const [brandTierFilter, setBrandTierFilter] = useState<'all' | 'Standard' | 'Growth' | 'Enterprise'>('all');
  const [brandModelFilter, setBrandModelFilter] = useState<'all' | 'single' | 'multi'>('all');
  const [brandSort, setBrandSort] = useState<'name_asc' | 'name_desc' | 'pod' | 'gaps_desc'>('name_asc');
  const [brandPage, setBrandPage] = useState(1);
  const [brandPageSize, setBrandPageSize] = useState(10);
  const [brandDrafts, setBrandDrafts] = useState<
    Record<number, { pod_id: number; tier: string; notes: string }>
  >({});

  // --- Leaves & Holidays Register State ---
  const [lhSearch, setLhSearch] = useState('');
  const [lhKindFilter, setLhKindFilter] = useState<'all' | 'leave' | 'holiday'>('all');
  const [lhStatusFilter, setLhStatusFilter] = useState<'all' | 'approved' | 'pending' | 'cancelled' | 'observed'>('all');
  const [lhSort, setLhSort] = useState<'date_desc' | 'date_asc' | 'name_asc'>('date_desc');
  const [lhPage, setLhPage] = useState(1);
  const [lhPageSize, setLhPageSize] = useState(10);

  useEffect(() => {
    setEvPage(1);
  }, [evSearch, evCatFilter, evSevFilter, evStatusFilter, evSort]);

  useEffect(() => {
    setEmpPage(1);
  }, [empSearch, empPodFilter, empRoleFilter, empSort]);

  useEffect(() => {
    setBrandPage(1);
  }, [brandSearch, brandPodFilter, brandTierFilter, brandModelFilter, brandSort]);

  useEffect(() => {
    setLhPage(1);
  }, [lhSearch, lhKindFilter, lhStatusFilter, lhSort]);

  // --- Derived Metrics & Lookups ---
  const empMetricsMap = useMemo(() => {
    const map = new Map<number, { working: number; leaves: number; brands: string[] }>();
    for (const e of bootstrap.employees) {
      map.set(e.id, { working: 0, leaves: 0, brands: [] });
    }
    for (const a of bootstrap.assignments) {
      const entry = map.get(a.employee_id);
      if (entry && a.brand_name) {
        const label = `${a.brand_name} (${a.process_code})`;
        if (!entry.brands.includes(label)) entry.brands.push(label);
      }
    }
    for (const re of roster.entries) {
      const entry = map.get(re.employee_id);
      if (!entry) continue;
      if (re.status === 'W' || re.status === 'BK') entry.working += 1;
      if (re.status === 'L' || re.status === 'CO') entry.leaves += 1;
    }
    return map;
  }, [bootstrap.employees, bootstrap.assignments, roster.entries]);

  const brandMetricsMap = useMemo(() => {
    const map = new Map<
      number,
      {
        uniqueEmps: string[];
        rulesSummary: string[];
        gaps: number;
      }
    >();
    for (const b of bootstrap.brands) {
      map.set(b.id, { uniqueEmps: [], rulesSummary: [], gaps: 0 });
    }
    for (const r of bootstrap.rules) {
      const m = map.get(r.brand_id);
      if (m) {
        m.rulesSummary.push(`${r.process_code}: ${r.calendar_mode} (min ${r.min_staff})`);
      }
    }
    for (const a of bootstrap.assignments) {
      const m = map.get(a.brand_id);
      if (m && a.employee_name && !m.uniqueEmps.includes(a.employee_name)) {
        m.uniqueEmps.push(a.employee_name);
      }
    }
    for (const cov of roster.coverage) {
      if (cov.status === 'understaffed') {
        const m = map.get(cov.brand_id);
        if (m) m.gaps += 1;
      }
    }
    return map;
  }, [bootstrap.brands, bootstrap.rules, bootstrap.assignments, roster.coverage]);

  // --- Filtered & Sorted Events ---
  const filteredEvents = useMemo(() => {
    const list = (bootstrap.events || []).filter((ev) => {
      if (evCatFilter !== 'all' && ev.category !== evCatFilter) return false;
      if (evSevFilter !== 'all' && ev.severity !== evSevFilter) return false;
      if (evStatusFilter !== 'all' && ev.status !== evStatusFilter) return false;
      if (evSearch.trim()) {
        const q = evSearch.toLowerCase();
        const hay = `${ev.event_date} ${ev.title} ${ev.description} ${ev.owner_name} ${ev.pod_name || ''} ${ev.brand_name || ''} ${ev.employee_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sevRank: Record<EventSeverity, number> = { critical: 0, warning: 1, info: 2 };
    const statusRank: Record<EventStatus, number> = { open: 0, in_progress: 1, resolved: 2 };

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (evSort === 'date_asc') return a.event_date.localeCompare(b.event_date) || a.id - b.id;
      if (evSort === 'severity') {
        return sevRank[a.severity] - sevRank[b.severity] || b.event_date.localeCompare(a.event_date);
      }
      if (evSort === 'status') {
        return statusRank[a.status] - statusRank[b.status] || b.event_date.localeCompare(a.event_date);
      }
      return b.event_date.localeCompare(a.event_date) || b.id - a.id;
    });
    return sorted;
  }, [bootstrap.events, evCatFilter, evSevFilter, evStatusFilter, evSearch, evSort]);

  const evTotalPages = Math.max(1, Math.ceil(filteredEvents.length / evPageSize));
  const safeEvPage = Math.min(evPage, evTotalPages);
  const paginatedEvents = useMemo(
    () => filteredEvents.slice((safeEvPage - 1) * evPageSize, safeEvPage * evPageSize),
    [filteredEvents, safeEvPage, evPageSize]
  );

  // --- Filtered & Sorted Employees ---
  const filteredEmployees = useMemo(() => {
    const list = bootstrap.employees.filter((e) => {
      if (empPodFilter !== 'ALL' && e.pod_id !== Number(empPodFilter)) return false;
      if (empRoleFilter === 'pod_lead' && e.role !== 'pod_lead') return false;
      if (empRoleFilter === 'specialist' && e.role === 'pod_lead') return false;
      if (empSearch.trim()) {
        const q = empSearch.toLowerCase();
        const m = empMetricsMap.get(e.id);
        const hay = `${e.name} ${e.email} ${e.pod_name || ''} ${e.skills.join(' ')} ${(m?.brands || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (empSort === 'name_asc') return a.name.localeCompare(b.name);
      if (empSort === 'name_desc') return b.name.localeCompare(a.name);
      if (empSort === 'working_desc') {
        return (empMetricsMap.get(b.id)?.working ?? 0) - (empMetricsMap.get(a.id)?.working ?? 0);
      }
      if (empSort === 'brands_desc') {
        return (empMetricsMap.get(b.id)?.brands.length ?? 0) - (empMetricsMap.get(a.id)?.brands.length ?? 0);
      }
      const podCmp = (a.pod_name || '').localeCompare(b.pod_name || '');
      if (podCmp !== 0) return podCmp;
      if (a.role !== b.role) return a.role === 'pod_lead' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [bootstrap.employees, empPodFilter, empRoleFilter, empSearch, empSort, empMetricsMap]);

  const empTotalPages = Math.max(1, Math.ceil(filteredEmployees.length / empPageSize));
  const safeEmpPage = Math.min(empPage, empTotalPages);
  const paginatedEmployees = useMemo(
    () => filteredEmployees.slice((safeEmpPage - 1) * empPageSize, safeEmpPage * empPageSize),
    [filteredEmployees, safeEmpPage, empPageSize]
  );

  // --- Filtered & Sorted Brands ---
  const filteredBrands = useMemo(() => {
    const list = bootstrap.brands.filter((b) => {
      if (brandPodFilter !== 'ALL' && b.pod_id !== Number(brandPodFilter)) return false;
      if (brandTierFilter !== 'all' && b.tier !== brandTierFilter) return false;
      const m = brandMetricsMap.get(b.id);
      if (brandModelFilter === 'single' && (m?.uniqueEmps.length ?? 0) > 1) return false;
      if (brandModelFilter === 'multi' && (m?.uniqueEmps.length ?? 0) <= 1) return false;
      if (brandSearch.trim()) {
        const q = brandSearch.toLowerCase();
        const hay = `${b.name} ${b.pod_name || ''} ${b.tier} ${b.notes} ${(m?.uniqueEmps || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (brandSort === 'name_desc') return b.name.localeCompare(a.name);
      if (brandSort === 'pod') return (a.pod_name || '').localeCompare(b.pod_name || '') || a.name.localeCompare(b.name);
      if (brandSort === 'gaps_desc') {
        return (brandMetricsMap.get(b.id)?.gaps ?? 0) - (brandMetricsMap.get(a.id)?.gaps ?? 0) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [bootstrap.brands, brandPodFilter, brandTierFilter, brandModelFilter, brandSearch, brandSort, brandMetricsMap]);

  const brandTotalPages = Math.max(1, Math.ceil(filteredBrands.length / brandPageSize));
  const safeBrandPage = Math.min(brandPage, brandTotalPages);
  const paginatedBrands = useMemo(
    () => filteredBrands.slice((safeBrandPage - 1) * brandPageSize, safeBrandPage * brandPageSize),
    [filteredBrands, safeBrandPage, brandPageSize]
  );

  // --- Combined Leaves & Holidays Register ---
  const combinedAvailability = useMemo(() => {
    type AvailabilityRow = {
      uid: string;
      rawId: number;
      kind: 'leave' | 'holiday';
      title: string;
      subtitle: string;
      start_date: string;
      end_date: string;
      categoryLabel: string;
      status: 'approved' | 'pending' | 'cancelled' | 'observed';
      notes: string;
    };

    const items: AvailabilityRow[] = [];
    for (const lv of bootstrap.leaves) {
      items.push({
        uid: `leave-${lv.id}`,
        rawId: lv.id,
        kind: 'leave',
        title: lv.employee_name || `Employee #${lv.employee_id}`,
        subtitle: lv.pod_name || 'Operations',
        start_date: lv.start_date,
        end_date: lv.end_date,
        categoryLabel:
          lv.leave_type === 'comp_off'
            ? 'Comp-Off'
            : lv.leave_type === 'unavailable'
            ? 'Unavailable'
            : 'Planned Leave',
        status: lv.status,
        notes: lv.reason,
      });
    }
    for (const hol of bootstrap.holidays) {
      items.push({
        uid: `hol-${hol.id}`,
        rawId: hol.id,
        kind: 'holiday',
        title: hol.name,
        subtitle: 'Company-Wide Holiday',
        start_date: hol.date,
        end_date: hol.date,
        categoryLabel: 'Public Holiday',
        status: 'observed',
        notes: '365_days brands remain staffed; others observe closure',
      });
    }

    const filtered = items.filter((item) => {
      if (lhKindFilter !== 'all' && item.kind !== lhKindFilter) return false;
      if (lhStatusFilter !== 'all' && item.status !== lhStatusFilter) return false;
      if (lhSearch.trim()) {
        const q = lhSearch.toLowerCase();
        const hay = `${item.title} ${item.subtitle} ${item.categoryLabel} ${item.start_date} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (lhSort === 'date_asc') return a.start_date.localeCompare(b.start_date);
      if (lhSort === 'name_asc') return a.title.localeCompare(b.title);
      return b.start_date.localeCompare(a.start_date);
    });
    return filtered;
  }, [bootstrap.leaves, bootstrap.holidays, lhKindFilter, lhStatusFilter, lhSearch, lhSort]);

  const lhTotalPages = Math.max(1, Math.ceil(combinedAvailability.length / lhPageSize));
  const safeLhPage = Math.min(lhPage, lhTotalPages);
  const paginatedAvailability = useMemo(
    () => combinedAvailability.slice((safeLhPage - 1) * lhPageSize, safeLhPage * lhPageSize),
    [combinedAvailability, safeLhPage, lhPageSize]
  );

  // --- Export Builders ---
  const getActiveExportTable = (): {
    filenamePrefix: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    if (section === 'events') {
      return {
        filenamePrefix: `company-events-register-${month}`,
        headers: [
          'Event ID',
          'Date',
          'Category',
          'Severity',
          'Status',
          'Title',
          'Description',
          'Pod',
          'Brand',
          'Employee',
          'Owner',
          'Source',
        ],
        rows: filteredEvents.map((ev) => [
          ev.id,
          ev.event_date,
          CATEGORY_LABELS[ev.category] || ev.category,
          ev.severity,
          ev.status,
          ev.title,
          ev.description,
          ev.pod_name || '-',
          ev.brand_name || '-',
          ev.employee_name || '-',
          ev.owner_name,
          ev.source,
        ]),
      };
    }

    if (section === 'employees') {
      return {
        filenamePrefix: `employee-register-${month}`,
        headers: [
          'Employee ID',
          'Name',
          'Email',
          'Pod',
          'Role',
          'Shift Window',
          'Preferred Weekly Off',
          'Skills',
          'Assigned Brands',
          `Working Days (${month})`,
          `Leave/CO Days (${month})`,
        ],
        rows: filteredEmployees.map((e) => {
          const m = empMetricsMap.get(e.id);
          return [
            e.id,
            e.name,
            e.email,
            e.pod_name || '',
            e.role === 'pod_lead' ? 'Pod Lead' : 'Specialist',
            e.shift_window,
            WEEKDAYS[e.preferred_weekly_off],
            e.skills.join(', '),
            m?.brands.join('; ') || 'Float / Escalation',
            m?.working ?? 0,
            m?.leaves ?? 0,
          ];
        }),
      };
    }

    if (section === 'brands') {
      return {
        filenamePrefix: `brand-register-${month}`,
        headers: [
          'Brand ID',
          'Brand Name',
          'Pod',
          'Tier',
          'Staffing Model',
          'Assigned Specialists',
          'Process Rules',
          `Coverage Gaps (${month})`,
          'Notes',
        ],
        rows: filteredBrands.map((b) => {
          const m = brandMetricsMap.get(b.id);
          return [
            b.id,
            b.name,
            b.pod_name || '',
            b.tier,
            (m?.uniqueEmps.length ?? 0) <= 1
              ? 'Single-Resource'
              : `${m?.uniqueEmps.length}-Employee Shared`,
            m?.uniqueEmps.join(', ') || 'Unassigned',
            m?.rulesSummary.join(' | ') || 'None',
            m?.gaps ?? 0,
            b.notes,
          ];
        }),
      };
    }

    return {
      filenamePrefix: `leaves-holidays-register-${month}`,
      headers: ['Record Type', 'Employee / Holiday', 'Pod / Scope', 'Start Date', 'End Date', 'Status', 'Notes'],
      rows: combinedAvailability.map((item) => [
        item.categoryLabel,
        item.title,
        item.subtitle,
        item.start_date,
        item.end_date,
        item.status,
        item.notes,
      ]),
    };
  };

  const handleExportCsv = () => {
    const { filenamePrefix, headers, rows } = getActiveExportTable();
    const csv = toCsv(headers, rows);
    downloadBlob(csv, `${filenamePrefix}.csv`, 'text/csv;charset=utf-8;');
  };

  const handleExportExcelWorkbook = () => {
    const wb = XLSX.utils.book_new();

    const eventsSheetData = (bootstrap.events || []).map((ev) => ({
      ID: ev.id,
      Date: ev.event_date,
      Category: CATEGORY_LABELS[ev.category] || ev.category,
      Severity: ev.severity,
      Status: ev.status,
      Title: ev.title,
      Description: ev.description,
      Pod: ev.pod_name || '-',
      Brand: ev.brand_name || '-',
      Employee: ev.employee_name || '-',
      Owner: ev.owner_name,
      Source: ev.source,
    }));

    const empSheetData = bootstrap.employees.map((e) => {
      const m = empMetricsMap.get(e.id);
      return {
        ID: e.id,
        Name: e.name,
        Email: e.email,
        Pod: e.pod_name || '',
        Role: e.role === 'pod_lead' ? 'Pod Lead' : 'Specialist',
        Shift: e.shift_window,
        Preferred_Weekly_Off: WEEKDAYS[e.preferred_weekly_off],
        Skills: e.skills.join(', '),
        Assigned_Accounts: m?.brands.join('; ') || 'Float Pool',
        Working_Days: m?.working ?? 0,
        Leave_Days: m?.leaves ?? 0,
      };
    });

    const brandSheetData = bootstrap.brands.map((b) => {
      const m = brandMetricsMap.get(b.id);
      return {
        ID: b.id,
        Brand: b.name,
        Pod: b.pod_name || '',
        Tier: b.tier,
        Staffing_Model:
          (m?.uniqueEmps.length ?? 0) <= 1 ? 'Single-Resource' : `${m?.uniqueEmps.length}-Employee`,
        Specialists: m?.uniqueEmps.join(', ') || 'Unassigned',
        Rules: m?.rulesSummary.join(' | ') || 'None',
        Coverage_Gaps: m?.gaps ?? 0,
        Notes: b.notes,
      };
    });

    const leaveSheetData = bootstrap.leaves.map((lv) => ({
      ID: lv.id,
      Employee: lv.employee_name || '',
      Pod: lv.pod_name || '',
      Start_Date: lv.start_date,
      End_Date: lv.end_date,
      Type: lv.leave_type,
      Status: lv.status,
      Reason: lv.reason,
    }));

    const holidaySheetData = bootstrap.holidays.map((h) => ({
      ID: h.id,
      Date: h.date,
      Holiday_Name: h.name,
    }));

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(eventsSheetData), 'Events Register');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(empSheetData), 'Employees');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(brandSheetData), 'Brands & Rules');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leaveSheetData), 'Leaves');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(holidaySheetData), 'Public Holidays');

    XLSX.writeFile(wb, `cadenceops-company-register-${month}.xlsx`);
  };

  const handleCopyForGoogleSheets = async () => {
    const { headers, rows } = getActiveExportTable();
    const tsv = toTsv(headers, rows);
    await navigator.clipboard.writeText(tsv);
    setCopiedSheets(true);
    setTimeout(() => setCopiedSheets(false), 3000);
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    await onCreateEvent({
      event_date: evDate,
      category: evCategory,
      severity: evSeverity,
      status: evStatus,
      title: evTitle.trim(),
      description: evDesc.trim(),
      pod_id: evPodId ? Number(evPodId) : null,
      brand_id: evBrandId ? Number(evBrandId) : null,
      employee_id: evEmpId ? Number(evEmpId) : null,
      owner_name: evOwner.trim() || 'Ops Manager',
    });
    setEvTitle('');
    setEvDesc('');
    setShowAddEvent(false);
  };

  const openEventsCount = (bootstrap.events || []).filter((e) => e.status !== 'resolved').length;
  const criticalEventsCount = (bootstrap.events || []).filter(
    (e) => e.severity === 'critical' && e.status !== 'resolved'
  ).length;

  return (
    <div className="space-y-6">
      {/* KPI Register Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Operational Event Log</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {(bootstrap.events || []).length}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {openEventsCount} open · {criticalEventsCount} critical
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Manual logs and system roster audits</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Employee Register</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {bootstrap.employees.length}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {bootstrap.pods.length} operational pods
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Pod leads, shifts, skills & allocations</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Brand Account Register</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {bootstrap.brands.length}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {bootstrap.rules.length} process rules
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Tiers, calendars & coverage ownership</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Availability & Holidays</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {bootstrap.leaves.length + bootstrap.holidays.length}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {bootstrap.leaves.length} leaves · {bootstrap.holidays.length} holidays
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">Approved time-off and client holidays</p>
        </div>
      </section>

      {/* Sub-Tabs & Export Action Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              ['events', `Events (${(bootstrap.events || []).length})`],
              ['employees', `Employees (${bootstrap.employees.length})`],
              ['brands', `Brands (${bootstrap.brands.length})`],
              ['leaves_holidays', `Leaves & Holidays (${bootstrap.leaves.length + bootstrap.holidays.length})`],
            ] as [RegisterSection, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                section === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcelWorkbook}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleCopyForGoogleSheets}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {copiedSheets ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSheets ? 'Copied for Google Sheets' : 'Copy for Google Sheets'}
          </button>
          <a
            href="https://sheets.new"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
            title="Open a blank Google Sheet and paste (Ctrl/Cmd+V) or use File → Import on the CSV"
          >
            sheets.new
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {copiedSheets && (
        <div
          role="status"
          className="px-4 py-2.5 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900 flex items-center justify-between gap-2"
        >
          <span>
            Copied tab-separated register table to clipboard. Open{' '}
            <a
              href="https://sheets.new"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline"
            >
              sheets.new
            </a>{' '}
            and press Ctrl+V (Cmd+V on Mac) to populate Google Sheets, or upload the downloaded CSV/Excel via File → Import.
          </span>
        </div>
      )}

      {/* SECTION 1: EVENTS & AUDIT REGISTER */}
      {section === 'events' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Operational Events Register ({filteredEvents.length})
              </h2>
              <input
                type="search"
                value={evSearch}
                onChange={(e) => setEvSearch(e.target.value)}
                placeholder="Search title, owner, brand, date..."
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <select
                aria-label="Filter events by category"
                value={evCatFilter}
                onChange={(e) => setEvCatFilter(e.target.value as 'all' | EventCategory)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Categories</option>
                {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter events by severity"
                value={evSevFilter}
                onChange={(e) => setEvSevFilter(e.target.value as 'all' | EventSeverity)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Severities</option>
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
                <option value="info">Info</option>
              </select>
              <select
                aria-label="Filter events by status"
                value={evStatusFilter}
                onChange={(e) => setEvStatusFilter(e.target.value as 'all' | EventStatus)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
              </select>
              <select
                aria-label="Sort events"
                value={evSort}
                onChange={(e) =>
                  setEvSort(e.target.value as 'date_desc' | 'date_asc' | 'severity' | 'status')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="date_desc">Sort: Latest Date</option>
                <option value="date_asc">Sort: Earliest Date</option>
                <option value="severity">Sort: Severity</option>
                <option value="status">Sort: Open First</option>
              </select>
            </div>

            {canManageRegister && (
              <button
                type="button"
                onClick={() => setShowAddEvent((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Event
              </button>
            )}
          </div>

          {showAddEvent && canManageRegister && (
            <form
              onSubmit={handleAddEvent}
              className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Event Date</label>
                  <input
                    type="date"
                    required
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={evCategory}
                    onChange={(e) => setEvCategory(e.target.value as EventCategory)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                  <select
                    value={evSeverity}
                    onChange={(e) => setEvSeverity(e.target.value as EventSeverity)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="info">Info</option>
                    <option value="warning">Warning</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={evStatus}
                    onChange={(e) => setEvStatus(e.target.value as EventStatus)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Owner</label>
                  <input
                    value={evOwner}
                    onChange={(e) => setEvOwner(e.target.value)}
                    placeholder="Ops Manager"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  aria-label="Event Pod"
                  value={evPodId}
                  onChange={(e) => setEvPodId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="">All / No Specific Pod</option>
                  {bootstrap.pods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Event Brand"
                  value={evBrandId}
                  onChange={(e) => setEvBrandId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="">No Specific Brand</option>
                  {bootstrap.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Event Employee"
                  value={evEmpId}
                  onChange={(e) => setEvEmpId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="">No Specific Employee</option>
                  {bootstrap.employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Event Title</label>
                  <input
                    required
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                    placeholder="e.g. Holiday surge readiness briefing"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div className="lg:col-span-2 flex gap-2">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Notes / Action Details</label>
                    <input
                      value={evDesc}
                      onChange={(e) => setEvDesc(e.target.value)}
                      placeholder="Operational context, resolution plan, or SLA notes..."
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="self-end px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                  >
                    Save Event
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Severity & Type</th>
                  <th className="py-2.5 px-3 font-medium">Event Title & Context</th>
                  <th className="py-2.5 px-3 font-medium">Linked Entity</th>
                  <th className="py-2.5 px-3 font-medium">Owner</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 text-right font-medium">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center text-xs text-slate-500">
                      No operational events match the active filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedEvents.map((ev: CompanyEvent) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {ev.event_date}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {ev.severity === 'critical' ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                          ) : ev.severity === 'warning' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          ) : (
                            <Info className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          )}
                          <span className="font-medium text-slate-800">
                            {CATEGORY_LABELS[ev.category] || ev.category}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                          {ev.severity} · {ev.source}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-md">
                        <div className="font-medium text-slate-900">{ev.title}</div>
                        {ev.description && (
                          <div className="text-slate-600 mt-0.5 leading-relaxed">{ev.description}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {[ev.pod_name, ev.brand_name, ev.employee_name].filter(Boolean).join(' · ') || 'Company-Wide'}
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{ev.owner_name}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <select
                          aria-label={`Status for ${ev.title}`}
                          value={ev.status}
                          disabled={busy || !canManageRegister}
                          onChange={(e) =>
                            onUpdateEvent(ev.id, { status: e.target.value as EventStatus })
                          }
                          className={`px-2 py-1 text-xs border border-slate-200 rounded bg-white font-medium disabled:opacity-60 ${
                            ev.status === 'resolved'
                              ? 'text-emerald-700'
                              : ev.status === 'in_progress'
                              ? 'text-blue-700'
                              : 'text-amber-700'
                          }`}
                        >
                          <option value="open">Open</option>
                          <option value="in_progress">In Progress</option>
                          <option value="resolved">Resolved</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManageRegister ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDeleteEvent(ev.id)}
                            aria-label={`Delete event ${ev.title}`}
                            className="text-slate-400 hover:text-red-600 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Read-only</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            totalItems={filteredEvents.length}
            page={safeEvPage}
            pageSize={evPageSize}
            pageSizeOptions={[10, 20, 50]}
            onPageChange={setEvPage}
            onPageSizeChange={setEvPageSize}
            itemLabel="events"
          />
        </section>
      )}

      {/* SECTION 2: EMPLOYEE REGISTER */}
      {section === 'employees' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Company Employee Register ({filteredEmployees.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                placeholder="Search name, email, skill, brand..."
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <select
                aria-label="Filter employee register by pod"
                value={empPodFilter}
                onChange={(e) => setEmpPodFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="ALL">All Pods</option>
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter employee register by role"
                value={empRoleFilter}
                onChange={(e) => setEmpRoleFilter(e.target.value as 'all' | 'pod_lead' | 'specialist')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Roles</option>
                <option value="pod_lead">Pod Leads</option>
                <option value="specialist">Specialists</option>
              </select>
              <select
                aria-label="Sort employee register"
                value={empSort}
                onChange={(e) =>
                  setEmpSort(
                    e.target.value as 'pod_role' | 'name_asc' | 'name_desc' | 'working_desc' | 'brands_desc'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="pod_role">Sort: Pod & Role</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
                <option value="name_desc">Sort: Name (Z–A)</option>
                <option value="working_desc">Sort: Working Days</option>
                <option value="brands_desc">Sort: Account Load</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Employee</th>
                  <th className="py-2.5 px-3 font-medium">Pod</th>
                  <th className="py-2.5 px-3 font-medium">Role</th>
                  <th className="py-2.5 px-3 font-medium">Shift</th>
                  <th className="py-2.5 px-3 font-medium">Pref. Weekly Off</th>
                  <th className="py-2.5 px-3 font-medium">Accounts & Skills</th>
                  <th className="py-2.5 px-3 text-right font-medium">Work / Leave</th>
                  <th className="py-2.5 px-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 px-4 text-center text-xs text-slate-500">
                      No employees match the active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedEmployees.map((emp) => {
                    const draft = empDrafts[emp.id] || {
                      pod_id: emp.pod_id,
                      role: emp.role,
                      preferred_weekly_off: emp.preferred_weekly_off,
                      shift_window: emp.shift_window,
                    };
                    const dirty =
                      draft.pod_id !== emp.pod_id ||
                      draft.role !== emp.role ||
                      draft.preferred_weekly_off !== emp.preferred_weekly_off ||
                      draft.shift_window !== emp.shift_window;
                    const m = empMetricsMap.get(emp.id);

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{emp.name}</div>
                          <div className="text-[11px] text-slate-500">{emp.email}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Pod for ${emp.name}`}
                            value={draft.pod_id}
                            onChange={(e) =>
                              setEmpDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, pod_id: Number(e.target.value) },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          >
                            {bootstrap.pods.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Role for ${emp.name}`}
                            value={draft.role}
                            onChange={(e) =>
                              setEmpDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, role: e.target.value },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          >
                            <option value="specialist">Specialist</option>
                            <option value="pod_lead">Pod Lead</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            aria-label={`Shift for ${emp.name}`}
                            value={draft.shift_window}
                            onChange={(e) =>
                              setEmpDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, shift_window: e.target.value },
                              }))
                            }
                            className="w-24 px-2 py-1 text-xs border border-slate-200 rounded font-mono bg-white"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Preferred weekly off for ${emp.name}`}
                            value={draft.preferred_weekly_off}
                            onChange={(e) =>
                              setEmpDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, preferred_weekly_off: Number(e.target.value) },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          >
                            {WEEKDAYS.map((wd, idx) => (
                              <option key={wd} value={idx}>
                                {wd}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 max-w-xs">
                          <div className="text-slate-700 truncate">
                            {m?.brands.length ? m.brands.join(', ') : 'Float / Escalation Pool'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            Skills: {emp.skills.join(', ')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-emerald-700 font-medium">{m?.working ?? 0}d</span>
                          <span className="mx-1 text-slate-300">/</span>
                          <span className="text-red-700">{m?.leaves ?? 0}d</span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {canManageRegister ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!dirty || busy}
                                onClick={async () => {
                                  await onUpdateEmployee(emp.id, draft);
                                  setEmpDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[emp.id];
                                    return next;
                                  });
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded ${
                                  dirty
                                    ? 'bg-blue-700 text-white hover:bg-blue-800'
                                    : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                }`}
                              >
                                <Save className="w-3 h-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                disabled={busy || emp.role === 'pod_lead'}
                                onClick={() => onDeleteEmployee(emp.id)}
                                title={emp.role === 'pod_lead' ? 'Pod leads cannot be deleted' : 'Remove employee'}
                                className="text-slate-400 hover:text-red-600 disabled:opacity-30 p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Read-only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            totalItems={filteredEmployees.length}
            page={safeEmpPage}
            pageSize={empPageSize}
            pageSizeOptions={[10, 20, 40]}
            onPageChange={setEmpPage}
            onPageSizeChange={setEmpPageSize}
            itemLabel="employees"
          />
        </section>
      )}

      {/* SECTION 3: BRANDS REGISTER */}
      {section === 'brands' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Company Brand & Account Register ({filteredBrands.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={brandSearch}
                onChange={(e) => setBrandSearch(e.target.value)}
                placeholder="Search brand, pod, specialist..."
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <select
                aria-label="Filter brand register by pod"
                value={brandPodFilter}
                onChange={(e) => setBrandPodFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="ALL">All Pods</option>
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter brand register by tier"
                value={brandTierFilter}
                onChange={(e) =>
                  setBrandTierFilter(e.target.value as 'all' | 'Standard' | 'Growth' | 'Enterprise')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Tiers</option>
                <option value="Enterprise">Enterprise</option>
                <option value="Growth">Growth</option>
                <option value="Standard">Standard</option>
              </select>
              <select
                aria-label="Filter brand register by staffing model"
                value={brandModelFilter}
                onChange={(e) => setBrandModelFilter(e.target.value as 'all' | 'single' | 'multi')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Models</option>
                <option value="single">Single-Resource</option>
                <option value="multi">Multi-Employee</option>
              </select>
              <select
                aria-label="Sort brand register"
                value={brandSort}
                onChange={(e) =>
                  setBrandSort(e.target.value as 'name_asc' | 'name_desc' | 'pod' | 'gaps_desc')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="name_asc">Sort: Name (A–Z)</option>
                <option value="name_desc">Sort: Name (Z–A)</option>
                <option value="pod">Sort: Pod</option>
                <option value="gaps_desc">Sort: Coverage Gaps</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Brand</th>
                  <th className="py-2.5 px-3 font-medium">Pod</th>
                  <th className="py-2.5 px-3 font-medium">Tier</th>
                  <th className="py-2.5 px-3 font-medium">Model & Specialists</th>
                  <th className="py-2.5 px-3 font-medium">Operating Rules</th>
                  <th className="py-2.5 px-3 font-medium">Account Notes</th>
                  <th className="py-2.5 px-3 text-right font-medium">Gaps</th>
                  <th className="py-2.5 px-4 text-right font-medium">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedBrands.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 px-4 text-center text-xs text-slate-500">
                      No brands match the active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedBrands.map((b) => {
                    const m = brandMetricsMap.get(b.id);
                    const draft = brandDrafts[b.id] || {
                      pod_id: b.pod_id,
                      tier: b.tier,
                      notes: b.notes,
                    };
                    const dirty =
                      draft.pod_id !== b.pod_id || draft.tier !== b.tier || draft.notes !== b.notes;

                    return (
                      <tr key={b.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {b.name}
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Pod for ${b.name}`}
                            value={draft.pod_id}
                            onChange={(e) =>
                              setBrandDrafts((prev) => ({
                                ...prev,
                                [b.id]: { ...draft, pod_id: Number(e.target.value) },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          >
                            {bootstrap.pods.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Tier for ${b.name}`}
                            value={draft.tier}
                            onChange={(e) =>
                              setBrandDrafts((prev) => ({
                                ...prev,
                                [b.id]: { ...draft, tier: e.target.value },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          >
                            <option value="Standard">Standard</option>
                            <option value="Growth">Growth</option>
                            <option value="Enterprise">Enterprise</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3 max-w-[200px]">
                          <div className="font-medium text-slate-800">
                            {(m?.uniqueEmps.length ?? 0) <= 1
                              ? 'Single-Resource'
                              : `${m?.uniqueEmps.length}-Employee`}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {m?.uniqueEmps.join(', ') || 'Unassigned'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 max-w-xs">
                          {m?.rulesSummary.join(' · ') || 'No rules'}
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            aria-label={`Notes for ${b.name}`}
                            value={draft.notes}
                            onChange={(e) =>
                              setBrandDrafts((prev) => ({
                                ...prev,
                                [b.id]: { ...draft, notes: e.target.value },
                              }))
                            }
                            className="w-44 px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className={(m?.gaps ?? 0) > 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                            {m?.gaps ?? 0}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {canManageRegister ? (
                            <button
                              type="button"
                              disabled={!dirty || busy}
                              onClick={async () => {
                                await onUpdateBrand(b.id, draft);
                                setBrandDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[b.id];
                                  return next;
                                });
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded ${
                                dirty
                                  ? 'bg-blue-700 text-white hover:bg-blue-800'
                                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              <Save className="w-3 h-3" />
                              Save
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Read-only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            totalItems={filteredBrands.length}
            page={safeBrandPage}
            pageSize={brandPageSize}
            pageSizeOptions={[10, 20, 40]}
            onPageChange={setBrandPage}
            onPageSizeChange={setBrandPageSize}
            itemLabel="brands"
          />
        </section>
      )}

      {/* SECTION 4: LEAVES & HOLIDAYS REGISTER */}
      {section === 'leaves_holidays' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Leaves, Comp-Offs & Holidays Register ({combinedAvailability.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={lhSearch}
                onChange={(e) => setLhSearch(e.target.value)}
                placeholder="Search employee, holiday, date..."
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <select
                aria-label="Filter register record kind"
                value={lhKindFilter}
                onChange={(e) => setLhKindFilter(e.target.value as 'all' | 'leave' | 'holiday')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Records</option>
                <option value="leave">Leaves & Comp-Offs</option>
                <option value="holiday">Public Holidays</option>
              </select>
              <select
                aria-label="Filter register status"
                value={lhStatusFilter}
                onChange={(e) =>
                  setLhStatusFilter(
                    e.target.value as 'all' | 'approved' | 'pending' | 'cancelled' | 'observed'
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
                <option value="cancelled">Cancelled</option>
                <option value="observed">Observed Holiday</option>
              </select>
              <select
                aria-label="Sort availability register"
                value={lhSort}
                onChange={(e) => setLhSort(e.target.value as 'date_desc' | 'date_asc' | 'name_asc')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="date_desc">Sort: Latest Date</option>
                <option value="date_asc">Sort: Earliest Date</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Date(s)</th>
                  <th className="py-2.5 px-3 font-medium">Record Type</th>
                  <th className="py-2.5 px-3 font-medium">Employee / Holiday</th>
                  <th className="py-2.5 px-3 font-medium">Scope / Pod</th>
                  <th className="py-2.5 px-3 font-medium">Notes / Reason</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedAvailability.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center text-xs text-slate-500">
                      No availability records match the active filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedAvailability.map((item) => (
                    <tr key={item.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {item.start_date === item.end_date
                          ? item.start_date
                          : `${item.start_date} → ${item.end_date}`}
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{item.categoryLabel}</td>
                      <td className="py-3 px-3 font-medium text-slate-900">{item.title}</td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{item.subtitle}</td>
                      <td className="py-3 px-3 text-slate-600 max-w-xs">{item.notes}</td>
                      <td className="py-3 px-3 whitespace-nowrap capitalize">
                        <span
                          className={`font-medium ${
                            item.status === 'approved'
                              ? 'text-emerald-700'
                              : item.status === 'observed'
                              ? 'text-indigo-700'
                              : item.status === 'cancelled'
                              ? 'text-slate-400'
                              : 'text-amber-700'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {!canManageRegister ? (
                          <span className="text-[11px] text-slate-400">Read-only</span>
                        ) : item.kind === 'leave' ? (
                          item.status === 'approved' ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onUpdateLeaveStatus(item.rawId, 'cancelled')}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            >
                              Cancel
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onUpdateLeaveStatus(item.rawId, 'approved')}
                              className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded"
                            >
                              Approve
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDeleteHoliday(item.rawId)}
                            aria-label={`Delete holiday ${item.title}`}
                            className="text-slate-400 hover:text-red-600 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            totalItems={combinedAvailability.length}
            page={safeLhPage}
            pageSize={lhPageSize}
            pageSizeOptions={[10, 20, 40]}
            onPageChange={setLhPage}
            onPageSizeChange={setLhPageSize}
            itemLabel="records"
          />
        </section>
      )}
    </div>
  );
};
