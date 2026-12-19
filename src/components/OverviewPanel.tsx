import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  UserCheck,
  ShieldAlert,
  FileText,
  MessageSquare,
} from 'lucide-react';
import { api } from '../api';
import type { BootstrapPayload, ConflictCategory, ConflictItem, MonthlyRosterPayload } from '../types';
import { PaginationBar } from './PaginationBar';

interface OverviewPanelProps {
  roster: MonthlyRosterPayload;
  bootstrap: BootstrapPayload;
  busy: boolean;
  canEditRoster?: boolean;
  canUseAi?: boolean;
  onAssignBackup: (
    date: string,
    employeeId: number,
    brandId: number,
    processId: number | null
  ) => Promise<void>;
  onJumpToView: (view: 'roster', stakeholderView?: 'brand' | 'company' | 'employee', focusId?: number) => void;
  onOpenAssistant: () => void;
}

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  roster,
  bootstrap,
  busy,
  canEditRoster = true,
  canUseAi = true,
  onAssignBackup,
  onJumpToView,
  onOpenAssistant,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical' | 'warning'>('all');
  const [podFilter, setPodFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ConflictCategory>('all');
  const [sortBy, setSortBy] = useState<'severity' | 'date_asc' | 'date_desc' | 'brand_asc'>('severity');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    setSummaryText(null);
    setSummaryError(null);
    setPage(1);
  }, [roster.month, roster.metrics.critical_conflicts, roster.metrics.warning_conflicts]);

  useEffect(() => {
    setPage(1);
  }, [severityFilter, podFilter, categoryFilter, sortBy, searchText]);

  const handleSummarizeConflicts = async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await api.getConflictSummary(roster.month);
      setSummaryText(res.summary);
    } catch (err) {
      setSummaryError((err as Error).message || 'Could not generate conflict summary.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const brandPodMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const b of bootstrap.brands) map.set(b.id, b.pod_id);
    return map;
  }, [bootstrap.brands]);

  const empPodMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const e of bootstrap.employees) map.set(e.id, e.pod_id);
    return map;
  }, [bootstrap.employees]);

  const filteredConflicts = useMemo(() => {
    const items = roster.conflicts.filter((c) => {
      if (severityFilter !== 'all' && c.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (podFilter !== 'ALL') {
        const targetPodId = Number(podFilter);
        const cPodId =
          (c.brand_id ? brandPodMap.get(c.brand_id) : undefined) ??
          (c.employee_id ? empPodMap.get(c.employee_id) : undefined);
        if (cPodId !== targetPodId) return false;
      }
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        const hay = `${c.title} ${c.explanation} ${c.brand_name || ''} ${c.employee_name || ''} ${c.process_code || ''} ${c.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...items];
    sorted.sort((a, b) => {
      if (sortBy === 'date_asc') {
        return a.date.localeCompare(b.date) || (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1);
      }
      if (sortBy === 'date_desc') {
        return b.date.localeCompare(a.date) || (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1);
      }
      if (sortBy === 'brand_asc') {
        const labelA = a.brand_name || a.employee_name || a.title;
        const labelB = b.brand_name || b.employee_name || b.title;
        return labelA.localeCompare(labelB) || a.date.localeCompare(b.date);
      }
      // default 'severity'
      if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
      return a.date.localeCompare(b.date) || (a.brand_name || '').localeCompare(b.brand_name || '');
    });
    return sorted;
  }, [
    roster.conflicts,
    severityFilter,
    categoryFilter,
    podFilter,
    sortBy,
    searchText,
    brandPodMap,
    empPodMap,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredConflicts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedConflicts = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredConflicts.slice(startIdx, startIdx + pageSize);
  }, [filteredConflicts, safePage, pageSize]);

  const podHealth = useMemo(() => {
    return bootstrap.pods.map((pod) => {
      const podCov = roster.coverage.filter((c) => c.pod_id === pod.id && c.required > 0);
      const covered = podCov.filter((c) => c.status === 'covered').length;
      const pct = podCov.length > 0 ? Math.round((covered / podCov.length) * 1000) / 10 : 100;
      const gaps = podCov.filter((c) => c.status === 'understaffed').length;
      return {
        ...pod,
        totalSlots: podCov.length,
        coveredSlots: covered,
        pct,
        gaps,
      };
    });
  }, [bootstrap.pods, roster.coverage]);

  const m = roster.metrics;

  return (
    <div className="space-y-8">
      {/* 4-Column Operational KPI Strip */}
      <section aria-label="Monthly roster summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Coverage Rate</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {m.coverage_rate.toFixed(1)}%
            </span>
            <span className={`text-xs font-medium ${m.coverage_rate >= 98 ? 'text-emerald-700' : 'text-amber-700'}`}>
              {m.covered_slots}/{m.total_required_slots} slots
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Brand-process-day requirements met
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Active Scheduling Conflicts</p>
          <div className="mt-2 flex items-baseline gap-3">
            <span
              className={`text-2xl font-semibold font-mono tabular-nums ${
                m.critical_conflicts > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {m.critical_conflicts}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              Critical · {m.warning_conflicts} Warnings
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {m.critical_conflicts > 0
              ? 'Requires backup cover or shift adjustment'
              : 'All mandatory client coverage satisfied'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Workforce Distribution</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {m.total_employees}
            </span>
            <span className="text-xs text-slate-600">
              Across {bootstrap.pods.length} Pods
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {bootstrap.pods.length} Pod Leads · {m.total_employees - bootstrap.pods.length} Specialists
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Brand Staffing Model</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {m.total_brands}
            </span>
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {m.single_resource_brands} Single · {m.multi_resource_brands} Multi
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {Math.round((m.single_resource_brands / Math.max(1, m.total_brands)) * 100)}% single-resource brands
          </p>
        </div>
      </section>

      {/* Natural-Language Conflict Summary Briefing */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Natural-Language Conflict Summary
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Executive briefing synthesized from {roster.month} roster coverage and backup availability
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canUseAi ? (
              <>
                <button
                  type="button"
                  onClick={onOpenAssistant}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask Roster Assistant
                </button>
                <button
                  type="button"
                  disabled={summaryLoading}
                  onClick={handleSummarizeConflicts}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {summaryLoading ? 'Summarizing...' : summaryText ? 'Refresh Summary' : 'Summarize Conflicts'}
                </button>
              </>
            ) : (
              <span className="text-xs text-slate-500">AI briefing requires use_ai permission</span>
            )}
          </div>
        </div>

        <div className="p-5">
          {!canUseAi ? (
            <p className="text-xs text-slate-500">
              AI conflict summaries and the Roster Assistant are disabled for your permission scope.
            </p>
          ) : (
            <>
              {summaryError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                  {summaryError}
                </div>
              )}
              {!summaryError && !summaryText && !summaryLoading && (
                <p className="text-xs text-slate-600">
                  Click <span className="font-medium text-slate-900">Summarize Conflicts</span> for a
                  plain-English breakdown of root causes, affected single-resource and multi-employee
                  brands, and top backup actions, or open the{' '}
                  <button
                    type="button"
                    onClick={onOpenAssistant}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    Roster Assistant
                  </button>{' '}
                  to query schedules directly.
                </p>
              )}
              {summaryLoading && (
                <div className="space-y-2">
                  <div className="h-3.5 bg-slate-100 rounded w-3/4 animate-pulse" />
                  <div className="h-3.5 bg-slate-100 rounded w-5/6 animate-pulse" />
                  <div className="h-3.5 bg-slate-100 rounded w-2/3 animate-pulse" />
                </div>
              )}
              {!summaryLoading && summaryText && (
                <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {summaryText}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Pod Coverage Health Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Operational Pod Coverage</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time validation of daily brand and process staffing across each pod lead's team
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToView('roster', 'company')}
            className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            Open Full Matrix <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-5">Pod</th>
                <th className="py-2.5 px-4">Pod Lead</th>
                <th className="py-2.5 px-4 text-right">Headcount</th>
                <th className="py-2.5 px-4 text-right">Required Slots</th>
                <th className="py-2.5 px-4 text-right">Coverage</th>
                <th className="py-2.5 px-5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {podHealth.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 px-5 font-medium text-slate-900">{p.name}</td>
                  <td className="py-3 px-4 text-slate-600">{p.lead_name || 'Unassigned'}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {p.member_count ?? 0}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {p.coveredSlots}/{p.totalSlots}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    {p.pct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-5 text-right">
                    {p.gaps > 0 ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {p.gaps} gap{p.gaps === 1 ? '' : 's'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Fully covered
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Conflict Detection & One-Click Resolution Queue */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Conflict Detection & Validation Queue</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mandatory coverage gaps, multi-brand cascading risks, and preference adjustments detected for {roster.month}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search brand, employee, date..."
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <select
              aria-label="Filter conflicts by pod"
              value={podFilter}
              onChange={(e) => setPodFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
            >
              <option value="ALL">All Pods</option>
              {bootstrap.pods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter conflicts by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | ConflictCategory)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
            >
              <option value="all">All Categories</option>
              <option value="single_resource_gap">Single-Resource Gap</option>
              <option value="insufficient_staffing">Insufficient Staffing</option>
              <option value="multi_brand_cascade">Multi-Brand Cascade</option>
              <option value="consecutive_days_exceeded">6+ Consecutive Days</option>
              <option value="preference_override">Preference Override</option>
            </select>
            <select
              aria-label="Sort conflicts"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'severity' | 'date_asc' | 'date_desc' | 'brand_asc')}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
            >
              <option value="severity">Sort: Severity</option>
              <option value="date_asc">Sort: Date (Earliest)</option>
              <option value="date_desc">Sort: Date (Latest)</option>
              <option value="brand_asc">Sort: Brand / Employee</option>
            </select>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'critical', 'warning'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setSeverityFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    severityFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'all'
                    ? `All (${roster.conflicts.length})`
                    : tab === 'critical'
                    ? `Critical (${m.critical_conflicts})`
                    : `Warnings (${m.warning_conflicts})`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredConflicts.length === 0 ? (
          <div className="p-10 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <p className="mt-2 text-sm font-medium text-slate-900">No matching conflicts found</p>
            <p className="mt-1 text-xs text-slate-500">
              All brand operating calendars and mandatory coverage requirements in this filter are satisfied.
            </p>
          </div>
        ) : (
          <>
          <div className="divide-y divide-slate-200">
            {paginatedConflicts.map((conflict: ConflictItem) => (
              <div key={conflict.id} className="p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                <div className="space-y-1.5 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {conflict.severity === 'critical' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Critical Gap
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Policy / Preference Notice
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-600">{conflict.date}</span>
                    {conflict.brand_name && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-700 font-medium">{conflict.brand_name}</span>
                      </>
                    )}
                    {conflict.process_code && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">/</span>
                        <span className="font-mono text-slate-600">{conflict.process_code}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{conflict.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{conflict.explanation}</p>
                </div>

                {/* Suggested 1-Click Backup Resolutions */}
                <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
                  {canEditRoster && conflict.suggested_backups.length > 0 && conflict.brand_id ? (
                    <div className="flex flex-col items-start lg:items-end gap-1.5">
                      <span className="text-xs font-medium text-slate-500">
                        Recommended Backup Cover
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {conflict.suggested_backups.slice(0, 2).map((b) => (
                          <button
                            key={b.employee_id}
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              onAssignBackup(
                                conflict.date,
                                b.employee_id,
                                conflict.brand_id!,
                                conflict.process_id
                              )
                            }
                            title={b.match_reason}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            Assign {b.employee_name}
                            <span className="text-blue-600 font-mono text-[11px]">
                              ({b.current_status})
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : conflict.brand_id ? (
                    <button
                      type="button"
                      onClick={() => onJumpToView('roster', 'brand', conflict.brand_id!)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      Inspect Brand Schedule
                    </button>
                  ) : conflict.employee_id ? (
                    <button
                      type="button"
                      onClick={() => onJumpToView('roster', 'employee', conflict.employee_id!)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      View Employee Calendar
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          <PaginationBar
            totalItems={filteredConflicts.length}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={[10, 20, 50]}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="conflicts"
          />
          </>
        )}
      </section>
    </div>
  );
};
