import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutGrid,
  CalendarDays,
  Building2,
  Users,
  CalendarOff,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  Cpu,
  ClipboardCheck,
} from 'lucide-react';
import { api } from './api';
import { OverviewPanel } from './components/OverviewPanel';
import { RosterMatrixView, type StakeholderView } from './components/RosterMatrixView';
import { BrandsRulesView } from './components/BrandsRulesView';
import { TeamPodsView } from './components/TeamPodsView';
import { LeavesHolidaysView } from './components/LeavesHolidaysView';
import { AiOperationsView } from './components/AiOperationsView';
import { CompanyRegisterView } from './components/CompanyRegisterView';
import { RosterAssistantDrawer } from './components/RosterAssistantDrawer';
import type {
  BootstrapPayload,
  CalendarMode,
  LeaveStatus,
  LeaveType,
  MonthlyRosterPayload,
  RosterStatus,
} from './types';

type NavTab =
  | 'overview'
  | 'roster'
  | 'brands'
  | 'team'
  | 'leaves'
  | 'register'
  | 'ai';

const TAB_TITLES: Record<NavTab, string> = {
  overview: 'Overview & Conflicts',
  roster: 'Monthly Roster',
  brands: 'Brands & Working Rules',
  team: 'Team & Operational Pods',
  leaves: 'Leaves & Holidays',
  register: 'Company Register',
  ai: 'AI Operations',
};

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview & Conflicts', icon: <LayoutGrid className="w-4 h-4" /> },
  { id: 'roster', label: 'Monthly Roster', icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'brands', label: 'Brands & Rules', icon: <Building2 className="w-4 h-4" /> },
  { id: 'team', label: 'Team & Pods', icon: <Users className="w-4 h-4" /> },
  { id: 'leaves', label: 'Leaves & Holidays', icon: <CalendarOff className="w-4 h-4" /> },
  { id: 'register', label: 'Company Register', icon: <ClipboardCheck className="w-4 h-4" /> },
  { id: 'ai', label: 'AI Operations', icon: <Cpu className="w-4 h-4" /> },
];

const MONTH_LABELS: Record<string, string> = {
  '2026-12': 'December 2026',
  '2027-01': 'January 2027',
  '2027-02': 'February 2027',
};

export default function App() {

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [stakeholderView, setStakeholderView] = useState<StakeholderView>('company');
  const [focusId, setFocusId] = useState<number | null>(null);
  const [month, setMonth] = useState<string>('2026-12');

  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [roster, setRoster] = useState<MonthlyRosterPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [assistantOpen, setAssistantOpen] = useState<boolean>(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const loadAll = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError(null);
    try {
      const [bootData, rosterData] = await Promise.all([
        api.getBootstrap(),
        api.getRoster(targetMonth),
      ]);
      setBootstrap(bootData);
      setRoster(rosterData);
    } catch (err) {
      setError((err as Error).message || 'Failed to load roster workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(month);
  }, [month, loadAll]);

  const refreshAfterMutation = async (message?: string) => {
    const [bootData, rosterData] = await Promise.all([
      api.getBootstrap(),
      api.getRoster(month),
    ]);
    setBootstrap(bootData);
    setRoster(rosterData);
    if (message) notify(message);
  };

  const handleGenerateRoster = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.generateRoster(month, true);
      setRoster(updated);
      notify(
        `Roster generated for ${MONTH_LABELS[month] || month} (${updated.metrics.coverage_rate.toFixed(1)}% coverage)`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateEntry = async (payload: {
    month: string;
    date: string;
    employee_id: number;
    status: RosterStatus;
    backup_for_brand_id?: number | null;
    backup_for_process_id?: number | null;
    notes?: string;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateRosterEntry(payload);
      setRoster(updated);
      notify(`Updated schedule for ${payload.date} and re-validated coverage`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignBackup = async (
    date: string,
    employeeId: number,
    brandId: number,
    processId: number | null
  ) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.assignBackup({
        month,
        date,
        employee_id: employeeId,
        brand_id: brandId,
        process_id: processId,
      });
      setRoster(updated);
      notify(`Backup cover assigned for ${date} — coverage updated`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      {/* Left Workspace Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 shrink-0 flex flex-col justify-between">
        <div>
          <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              CadenceOps
            </span>
          </div>

          <nav aria-label="Workspace navigation" className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 text-left ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.id === 'overview' && roster && roster.metrics.critical_conflicts > 0 && (
                    <span
                      className={`ml-auto font-mono tabular-nums text-[11px] ${
                        active ? 'text-red-300' : 'text-red-600 font-semibold'
                      }`}
                    >
                      {roster.metrics.critical_conflicts}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-200 space-y-3">
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Roster Assistant
          </button>

          <div className="hidden lg:block px-2 text-xs text-slate-500 space-y-1">
            <div className="font-medium text-slate-700">Scheduling Priority</div>
            <p className="leading-relaxed">
              Approved leaves and client coverage take priority over weekly-off preferences.
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: 3 clean zones */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-8">
          <div className="text-sm font-semibold text-slate-900 whitespace-nowrap shrink-0">
            Operations / {TAB_TITLES[activeTab]}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600 whitespace-nowrap shrink-0">
            <label htmlFor="month-select" className="font-medium text-slate-500">
              Planning Month
            </label>
            <select
              id="month-select"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {(bootstrap?.available_months || ['2026-12', '2027-01', '2027-02']).map((m) => (
                <option key={m} value={m}>
                  {MONTH_LABELS[m] || m}
                </option>
              ))}
            </select>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              disabled={busy || loading}
              onClick={handleGenerateRoster}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Generate Roster
            </button>
          </div>
        </header>

        {/* Feedback Banners */}
        {error && (
          <div
            role="alert"
            className="mx-6 mt-4 px-4 py-3 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-3 text-xs text-red-800"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button type="button" onClick={() => setError(null)} className="font-medium underline">
              Dismiss
            </button>
          </div>
        )}

        {toast && (
          <div
            role="status"
            className="mx-6 mt-4 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2 text-xs text-emerald-800"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {loading || !bootstrap || !roster ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
                ))}
              </div>
              <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewPanel
                  roster={roster}
                  bootstrap={bootstrap}
                  busy={busy}
                  onAssignBackup={handleAssignBackup}
                  onJumpToView={(view, sv, fId) => {
                    if (sv) setStakeholderView(sv);
                    if (fId) setFocusId(fId);
                    setActiveTab(view);
                  }}
                  onOpenAssistant={() => setAssistantOpen(true)}
                />
              )}

              {activeTab === 'roster' && (
                <RosterMatrixView
                  roster={roster}
                  bootstrap={bootstrap}
                  stakeholderView={stakeholderView}
                  onChangeStakeholderView={(v) => {
                    setFocusId(null);
                    setStakeholderView(v);
                  }}
                  focusId={focusId}
                  busy={busy}
                  onUpdateEntry={handleUpdateEntry}
                />
              )}

              {activeTab === 'brands' && (
                <BrandsRulesView
                  bootstrap={bootstrap}
                  busy={busy}
                  onCreateBrand={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createBrand(payload);
                      await refreshAfterMutation(`Brand "${payload.name}" added`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateRule={async (id, payload) => {
                    setBusy(true);
                    try {
                      await api.updateRule(id, payload);
                      await refreshAfterMutation('Brand working-day rule updated and re-validated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpsertRule={async (payload: {
                    brand_id: number;
                    process_id: number;
                    calendar_mode: CalendarMode;
                    min_staff: number;
                    peak_days: number[];
                    peak_min_staff: number;
                  }) => {
                    setBusy(true);
                    try {
                      await api.upsertRule(payload);
                      await refreshAfterMutation('Process coverage rule saved');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onCreateAssignment={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createAssignment(payload);
                      await refreshAfterMutation('Resource assignment added and validated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteAssignment={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteAssignment(id);
                      await refreshAfterMutation('Resource assignment removed');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

              {activeTab === 'team' && (
                <TeamPodsView
                  bootstrap={bootstrap}
                  busy={busy}
                  onCreateEmployee={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createEmployee(payload);
                      await api.generateRoster(month, true);
                      await refreshAfterMutation(`Added ${payload.name} to team`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteEmployee={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteEmployee(id);
                      await refreshAfterMutation('Employee removed');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onCreatePod={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createPod(payload);
                      await refreshAfterMutation(`Operational pod "${payload.name}" created`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onCreateProcess={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createProcess(payload);
                      await refreshAfterMutation(`Process "${payload.code}" added`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

              {activeTab === 'leaves' && (
                <LeavesHolidaysView
                  bootstrap={bootstrap}
                  month={month}
                  busy={busy}
                  onCreateLeave={async (payload: {
                    employee_id: number;
                    start_date: string;
                    end_date: string;
                    leave_type: LeaveType;
                    status: LeaveStatus;
                    reason: string;
                    month: string;
                  }) => {
                    setBusy(true);
                    try {
                      await api.createLeave(payload);
                      await refreshAfterMutation('Absence applied to roster and coverage re-validated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateLeaveStatus={async (id, status) => {
                    setBusy(true);
                    try {
                      await api.updateLeaveStatus(id, status);
                      await refreshAfterMutation(`Leave status updated to ${status} and roster synced`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onCreateHoliday={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createHoliday(payload);
                      await refreshAfterMutation(`Holiday "${payload.name}" added`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteHoliday={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteHoliday(id);
                      await refreshAfterMutation('Public holiday removed');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

              {activeTab === 'ai' && (
                <AiOperationsView
                  month={month}
                  bootstrap={bootstrap}
                  roster={roster}
                  onAssignBackup={handleAssignBackup}
                  onCreateLeave={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createLeave(payload);
                      await refreshAfterMutation('Leave applied and coverage re-validated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateRule={async (id, payload) => {
                    setBusy(true);
                    try {
                      await api.updateRule(id, payload);
                      await refreshAfterMutation('Brand rule updated and coverage re-validated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onCreateHoliday={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createHoliday(payload);
                      await refreshAfterMutation(`Public holiday "${payload.name}" added`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

              {activeTab === 'register' && (
                <CompanyRegisterView
                  bootstrap={bootstrap}
                  roster={roster}
                  month={month}
                  busy={busy}
                  onCreateEvent={async (payload) => {
                    setBusy(true);
                    try {
                      await api.createEvent(payload);
                      await refreshAfterMutation('Operational event logged to Company Register');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateEvent={async (id, payload) => {
                    setBusy(true);
                    try {
                      await api.updateEvent(id, payload);
                      await refreshAfterMutation('Company event updated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteEvent={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteEvent(id);
                      await refreshAfterMutation('Company event deleted');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateEmployee={async (id, payload) => {
                    setBusy(true);
                    try {
                      await api.updateEmployee(id, payload);
                      await refreshAfterMutation('Employee register updated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteEmployee={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteEmployee(id);
                      await refreshAfterMutation('Employee removed from register');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateBrand={async (id, payload) => {
                    setBusy(true);
                    try {
                      await api.updateBrand(id, payload);
                      await refreshAfterMutation('Brand register updated');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onUpdateLeaveStatus={async (id, status) => {
                    setBusy(true);
                    try {
                      await api.updateLeaveStatus(id, status);
                      await refreshAfterMutation(`Leave status updated to ${status}`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  onDeleteHoliday={async (id) => {
                    setBusy(true);
                    try {
                      await api.deleteHoliday(id);
                      await refreshAfterMutation('Public holiday removed');
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              )}

            </>
          )}
        </main>
      </div>

      <RosterAssistantDrawer
        open={assistantOpen}
        month={month}
        onClose={() => setAssistantOpen(false)}
      />
    </div>
  );
}
