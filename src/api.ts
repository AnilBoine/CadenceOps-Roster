import type {
  BootstrapPayload,
  CalendarMode,
  EventCategory,
  EventSeverity,
  EventStatus,
  FairnessAuditResponse,
  HandoverDigestResponse,
  LeaveImpactResponse,
  LeaveStatus,
  LeaveType,
  MonthlyRosterPayload,
  ParsedCommandResponse,
  RosterStatus,
  SwapPlanResponse,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  const res = await fetch(url, {
    ...options,
    headers,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  exportRosterCsv: async (month: string): Promise<void> => {
    const res = await fetch(`/api/roster/export?month=${encodeURIComponent(month)}`);
    if (!res.ok) {
      let msg = `Export failed (${res.status})`;
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roster-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getBootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),

  getRoster: (month: string) =>
    requestJson<MonthlyRosterPayload>(`/api/roster?month=${encodeURIComponent(month)}`),

  generateRoster: (month: string, preserveManualOverrides = true) =>
    requestJson<MonthlyRosterPayload>('/api/roster/generate', {
      method: 'POST',
      body: JSON.stringify({ month, preserveManualOverrides }),
    }),

  updateRosterEntry: (payload: {
    month: string;
    date: string;
    employee_id: number;
    status: RosterStatus;
    backup_for_brand_id?: number | null;
    backup_for_process_id?: number | null;
    notes?: string;
  }) =>
    requestJson<MonthlyRosterPayload>('/api/roster/entry', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  assignBackup: (payload: {
    month: string;
    date: string;
    employee_id: number;
    brand_id: number;
    process_id?: number | null;
  }) =>
    requestJson<MonthlyRosterPayload>('/api/roster/assign-backup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createEmployee: (payload: {
    name: string;
    email: string;
    role: string;
    pod_id: number;
    preferred_weekly_off: number;
    shift_window: string;
    skills: string[];
  }) =>
    requestJson<{ id: number }>('/api/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteEmployee: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/employees/${id}`, { method: 'DELETE' }),

  createBrand: (payload: {
    name: string;
    pod_id: number;
    tier: string;
    notes?: string;
    process_id?: number;
    calendar_mode?: CalendarMode;
    min_staff?: number;
  }) =>
    requestJson<{ id: number }>('/api/brands', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  upsertRule: (payload: {
    brand_id: number;
    process_id: number;
    calendar_mode: CalendarMode;
    min_staff: number;
    peak_days: number[];
    peak_min_staff: number;
  }) =>
    requestJson<{ ok: boolean }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRule: (
    id: number,
    payload: {
      calendar_mode: CalendarMode;
      min_staff: number;
      peak_days: number[];
      peak_min_staff: number;
    }
  ) =>
    requestJson<{ ok: boolean }>(`/api/rules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createAssignment: (payload: {
    employee_id: number;
    brand_id: number;
    process_id: number;
  }) =>
    requestJson<{ ok: boolean }>('/api/assignments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteAssignment: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/assignments/${id}`, { method: 'DELETE' }),

  createLeave: (payload: {
    employee_id: number;
    start_date: string;
    end_date: string;
    leave_type: LeaveType;
    status: LeaveStatus;
    reason: string;
    month: string;
  }) =>
    requestJson<{ id: number }>('/api/leaves', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateLeaveStatus: (id: number, status: LeaveStatus) =>
    requestJson<{ ok: boolean }>(`/api/leaves/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  createHoliday: (payload: { date: string; name: string }) =>
    requestJson<{ id: number }>('/api/holidays', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteHoliday: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/holidays/${id}`, { method: 'DELETE' }),

  createPod: (payload: { name: string; description: string }) =>
    requestJson<{ id: number }>('/api/pods', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createProcess: (payload: { code: string; name: string; description: string }) =>
    requestJson<{ id: number }>('/api/processes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEmployee: (
    id: number,
    payload: {
      role?: string;
      pod_id?: number;
      preferred_weekly_off?: number;
      shift_window?: string;
      skills?: string[];
    }
  ) =>
    requestJson<{ ok: boolean }>(`/api/employees/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateBrand: (
    id: number,
    payload: {
      pod_id?: number;
      tier?: string;
      notes?: string;
    }
  ) =>
    requestJson<{ ok: boolean }>(`/api/brands/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createEvent: (payload: {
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
  }) =>
    requestJson<{ id: number }>('/api/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEvent: (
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
  ) =>
    requestJson<{ ok: boolean }>(`/api/events/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteEvent: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/events/${id}`, { method: 'DELETE' }),

  getConflictSummary: (month: string) =>
    requestJson<{
      summary: string;
      month: string;
      critical_count: number;
      warning_count: number;
    }>('/api/ai/conflict-summary', {
      method: 'POST',
      body: JSON.stringify({ month }),
    }),

  askRosterAssistant: (payload: {
    month: string;
    question: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) =>
    requestJson<{ answer: string; month: string }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSwapPlan: (month: string, pod_id?: number | null) =>
    requestJson<SwapPlanResponse>('/api/ai/swap-plan', {
      method: 'POST',
      body: JSON.stringify({ month, pod_id: pod_id || null }),
    }),

  parseNaturalCommand: (month: string, command: string) =>
    requestJson<ParsedCommandResponse>('/api/ai/parse-command', {
      method: 'POST',
      body: JSON.stringify({ month, command }),
    }),

  getFairnessAudit: (month: string) =>
    requestJson<FairnessAuditResponse>('/api/ai/fairness-audit', {
      method: 'POST',
      body: JSON.stringify({ month }),
    }),

  getHandoverDigest: (month: string, pod_id?: number | null) =>
    requestJson<HandoverDigestResponse>('/api/ai/handover-digest', {
      method: 'POST',
      body: JSON.stringify({ month, pod_id: pod_id || null }),
    }),

  simulateLeaveImpact: (payload: {
    month: string;
    employee_id: number;
    start_date: string;
    end_date: string;
  }) =>
    requestJson<LeaveImpactResponse>('/api/ai/leave-impact', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
