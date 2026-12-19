import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Terminal,
  Scale,
  ClipboardList,
  FlaskConical,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Copy,
  Check,
  UserCheck,
} from 'lucide-react';
import { api } from '../api';
import { PaginationBar } from './PaginationBar';
import type {
  BootstrapPayload,
  CalendarMode,
  FairnessAuditResponse,
  HandoverDigestResponse,
  LeaveImpactResponse,
  LeaveStatus,
  LeaveType,
  MonthlyRosterPayload,
  ParsedCommandResponse,
  SwapPlanResponse,
  SwapProposal,
} from '../types';

type AiToolTab = 'swap' | 'command' | 'fairness' | 'handover' | 'whatif';

interface AiOperationsViewProps {
  month: string;
  bootstrap: BootstrapPayload;
  roster: MonthlyRosterPayload;
  onAssignBackup: (
    date: string,
    employeeId: number,
    brandId: number,
    processId: number | null
  ) => Promise<void>;
  onCreateLeave: (payload: {
    employee_id: number;
    start_date: string;
    end_date: string;
    leave_type: LeaveType;
    status: LeaveStatus;
    reason: string;
    month: string;
  }) => Promise<void>;
  onUpdateRule: (
    id: number,
    payload: {
      calendar_mode: CalendarMode;
      min_staff: number;
      peak_days: number[];
      peak_min_staff: number;
    }
  ) => Promise<void>;
  onCreateHoliday: (payload: { date: string; name: string }) => Promise<void>;
}

const EXAMPLE_COMMANDS = [
  'Aarav Mehta is on planned leave from 2026-12-22 to 2026-12-23 for family travel',
  'Update Lumina Skin ACC calendar rule to 365_days with min staff 1',
  'Add public holiday on 2026-12-26 named Boxing Day',
];

export const AiOperationsView: React.FC<AiOperationsViewProps> = ({
  month,
  bootstrap,
  roster,
  onAssignBackup,
  onCreateLeave,
  onUpdateRule,
  onCreateHoliday,
}) => {
  const [subTab, setSubTab] = useState<AiToolTab>('swap');

  // 1. Swap Plan state
  const [swapPodId, setSwapPodId] = useState<string>('ALL');
  const [swapLoading, setSwapLoading] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [swapPlan, setSwapPlan] = useState<SwapPlanResponse | null>(null);
  const [appliedProposalIds, setAppliedProposalIds] = useState<Set<string>>(new Set());

  // 2. Natural Command state
  const [cmdInput, setCmdInput] = useState('');
  const [cmdLoading, setCmdLoading] = useState(false);
  const [cmdError, setCmdError] = useState<string | null>(null);
  const [parsedCmd, setParsedCmd] = useState<ParsedCommandResponse | null>(null);
  const [cmdAppliedMsg, setCmdAppliedMsg] = useState<string | null>(null);

  // 3. Fairness Audit state
  const [fairLoading, setFairLoading] = useState(false);
  const [fairError, setFairError] = useState<string | null>(null);
  const [fairAudit, setFairAudit] = useState<FairnessAuditResponse | null>(null);
  const [fairSearch, setFairSearch] = useState('');
  const [fairPodFilter, setFairPodFilter] = useState<string>('ALL');
  const [fairSortBy, setFairSortBy] = useState<
    'streak_desc' | 'overrides_desc' | 'backup_desc' | 'working_desc' | 'name_asc'
  >('streak_desc');
  const [fairPage, setFairPage] = useState(1);
  const [fairPageSize, setFairPageSize] = useState(10);

  useEffect(() => {
    setFairPage(1);
  }, [fairSearch, fairPodFilter, fairSortBy, fairAudit]);

  const filteredFairStats = useMemo(() => {
    if (!fairAudit) return [];
    const list = fairAudit.workload_stats.filter((st) => {
      if (fairPodFilter !== 'ALL' && st.pod_name !== fairPodFilter) return false;
      if (fairSearch.trim()) {
        const q = fairSearch.toLowerCase();
        if (!st.name.toLowerCase().includes(q) && !st.pod_name.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (fairSortBy === 'overrides_desc') {
        return b.pref_off_overrides - a.pref_off_overrides || a.name.localeCompare(b.name);
      }
      if (fairSortBy === 'backup_desc') {
        return b.backup_days - a.backup_days || a.name.localeCompare(b.name);
      }
      if (fairSortBy === 'working_desc') {
        return b.working_days - a.working_days || a.name.localeCompare(b.name);
      }
      if (fairSortBy === 'name_asc') {
        return a.name.localeCompare(b.name);
      }
      return (
        b.max_consecutive_streak - a.max_consecutive_streak ||
        b.working_days - a.working_days ||
        a.name.localeCompare(b.name)
      );
    });
    return sorted;
  }, [fairAudit, fairPodFilter, fairSearch, fairSortBy]);

  const fairTotalPages = Math.max(1, Math.ceil(filteredFairStats.length / fairPageSize));
  const safeFairPage = Math.min(fairPage, fairTotalPages);
  const paginatedFairStats = useMemo(() => {
    const startIdx = (safeFairPage - 1) * fairPageSize;
    return filteredFairStats.slice(startIdx, startIdx + fairPageSize);
  }, [filteredFairStats, safeFairPage, fairPageSize]);

  // 4. Handover Digest state
  const [handoverPodId, setHandoverPodId] = useState<string>('ALL');
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [handoverError, setHandoverError] = useState<string | null>(null);
  const [handover, setHandover] = useState<HandoverDigestResponse | null>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);

  // 5. Leave What-If Simulator state
  const [simEmpId, setSimEmpId] = useState<number>(bootstrap.employees[1]?.id ?? 1);
  const [simStart, setSimStart] = useState<string>(`${month}-16`);
  const [simEnd, setSimEnd] = useState<string>(`${month}-17`);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<LeaveImpactResponse | null>(null);

  // Handlers
  const handleGenerateSwapPlan = async () => {
    setSwapLoading(true);
    setSwapError(null);
    setAppliedProposalIds(new Set());
    try {
      const res = await api.getSwapPlan(
        month,
        swapPodId === 'ALL' ? null : Number(swapPodId)
      );
      setSwapPlan(res);
    } catch (err) {
      setSwapError((err as Error).message);
    } finally {
      setSwapLoading(false);
    }
  };

  const handleApplyProposal = async (p: SwapProposal) => {
    await onAssignBackup(p.date, p.recommended_employee_id, p.brand_id, p.process_id);
    setAppliedProposalIds((prev) => new Set(prev).add(p.id));
  };

  const handleApplyAllProposals = async () => {
    if (!swapPlan) return;
    for (const p of swapPlan.proposals) {
      if (!appliedProposalIds.has(p.id)) {
        await onAssignBackup(p.date, p.recommended_employee_id, p.brand_id, p.process_id);
        setAppliedProposalIds((prev) => new Set(prev).add(p.id));
      }
    }
  };

  const handleParseCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    setCmdLoading(true);
    setCmdError(null);
    setCmdAppliedMsg(null);
    try {
      const res = await api.parseNaturalCommand(month, cmdInput.trim());
      setParsedCmd(res);
    } catch (err) {
      setCmdError((err as Error).message);
    } finally {
      setCmdLoading(false);
    }
  };

  const handleConfirmCommand = async () => {
    if (!parsedCmd) return;
    setCmdLoading(true);
    setCmdError(null);
    try {
      if (parsedCmd.action_type === 'create_leave' && parsedCmd.leave_payload) {
        const lp = parsedCmd.leave_payload;
        await onCreateLeave({
          employee_id: lp.employee_id,
          start_date: lp.start_date,
          end_date: lp.end_date,
          leave_type: lp.leave_type,
          status: 'approved',
          reason: lp.reason,
          month,
        });
        setCmdAppliedMsg(`Applied leave for ${lp.employee_name} (${lp.start_date} to ${lp.end_date}).`);
      } else if (parsedCmd.action_type === 'update_rule' && parsedCmd.rule_payload) {
        const rp = parsedCmd.rule_payload;
        const existing = bootstrap.rules.find((r) => r.id === rp.rule_id);
        await onUpdateRule(rp.rule_id, {
          calendar_mode: rp.calendar_mode,
          min_staff: rp.min_staff,
          peak_days: existing?.peak_days || [],
          peak_min_staff: Math.max(rp.min_staff, existing?.peak_min_staff || rp.min_staff),
        });
        setCmdAppliedMsg(`Updated ${rp.brand_name} (${rp.process_code}) to ${rp.calendar_mode}.`);
      } else if (parsedCmd.action_type === 'create_holiday' && parsedCmd.holiday_payload) {
        const hp = parsedCmd.holiday_payload;
        await onCreateHoliday({ date: hp.date, name: hp.name });
        setCmdAppliedMsg(`Added public holiday ${hp.name} (${hp.date}).`);
      }
      setParsedCmd(null);
      setCmdInput('');
    } catch (err) {
      setCmdError((err as Error).message);
    } finally {
      setCmdLoading(false);
    }
  };

  const handleRunFairnessAudit = async () => {
    setFairLoading(true);
    setFairError(null);
    try {
      const res = await api.getFairnessAudit(month);
      setFairAudit(res);
    } catch (err) {
      setFairError((err as Error).message);
    } finally {
      setFairLoading(false);
    }
  };

  const handleGenerateHandover = async () => {
    setHandoverLoading(true);
    setHandoverError(null);
    setCopiedDigest(false);
    try {
      const res = await api.getHandoverDigest(
        month,
        handoverPodId === 'ALL' ? null : Number(handoverPodId)
      );
      setHandover(res);
    } catch (err) {
      setHandoverError((err as Error).message);
    } finally {
      setHandoverLoading(false);
    }
  };

  const handleCopyDigest = async () => {
    if (!handover) return;
    await navigator.clipboard.writeText(handover.digest);
    setCopiedDigest(true);
    setTimeout(() => setCopiedDigest(false), 2000);
  };

  const handleSimulateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await api.simulateLeaveImpact({
        month,
        employee_id: simEmpId,
        start_date: simStart,
        end_date: simEnd,
      });
      setSimResult(res);
    } catch (err) {
      setSimError((err as Error).message);
    } finally {
      setSimLoading(false);
    }
  };

  const toolTabs: { id: AiToolTab; label: string; icon: React.ReactNode }[] = [
    { id: 'swap', label: 'Swap & Backup Planner', icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
    { id: 'command', label: 'Quick Command Intake', icon: <Terminal className="w-3.5 h-3.5" /> },
    { id: 'fairness', label: 'Fairness & Burnout Audit', icon: <Scale className="w-3.5 h-3.5" /> },
    { id: 'handover', label: 'Pod Lead Handover', icon: <ClipboardList className="w-3.5 h-3.5" /> },
    { id: 'whatif', label: 'Leave What-If Simulator', icon: <FlaskConical className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {toolTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="text-xs text-slate-500 font-mono tabular-nums">
          {month} · {roster.metrics.critical_conflicts} critical gaps
        </div>
      </div>

      {/* 1. Smart Shift-Swap & Backup Planner */}
      {subTab === 'swap' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Smart Shift-Swap & Backup Coverage Planner
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generates a balanced multi-day backup assignment plan across eligible same-pod specialists
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter pod for swap plan"
                value={swapPodId}
                onChange={(e) => setSwapPodId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">All Pods</option>
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={swapLoading}
                onClick={handleGenerateSwapPlan}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {swapLoading ? 'Planning...' : 'Generate Swap Plan'}
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {swapError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {swapError}
              </div>
            )}

            {!swapPlan && !swapLoading && !swapError && (
              <p className="text-xs text-slate-600">
                Select a pod scope and click <span className="font-medium text-slate-900">Generate Swap Plan</span> to resolve open coverage gaps with balanced backup assignments.
              </p>
            )}

            {swapPlan && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-4">
                  <p className="text-xs text-slate-700 leading-relaxed max-w-3xl">
                    {swapPlan.strategy_summary}
                  </p>
                  {swapPlan.proposals.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyAllProposals}
                      disabled={swapPlan.proposals.every((p) => appliedProposalIds.has(p.id))}
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      Apply All Proposals ({swapPlan.proposals.filter((p) => !appliedProposalIds.has(p.id)).length})
                    </button>
                  )}
                </div>

                {swapPlan.proposals.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                          <th className="py-2.5 px-4 font-medium">Date</th>
                          <th className="py-2.5 px-3 font-medium">Uncovered Brand / Process</th>
                          <th className="py-2.5 px-3 font-medium">Recommended Backup</th>
                          <th className="py-2.5 px-3 font-medium">Rationale</th>
                          <th className="py-2.5 px-4 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {swapPlan.proposals.map((p) => {
                          const applied = appliedProposalIds.has(p.id);
                          return (
                            <tr key={p.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                                {p.date}
                              </td>
                              <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                                {p.brand_name}{' '}
                                {p.process_code && (
                                  <span className="font-mono text-slate-500 font-normal">
                                    / {p.process_code}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-slate-800 whitespace-nowrap">
                                {p.recommended_employee_name}{' '}
                                <span className="font-mono text-[11px] text-slate-500">
                                  ({p.current_status})
                                </span>
                              </td>
                              <td className="py-3 px-3 text-slate-600">{p.rationale}</td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                {applied ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Applied
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleApplyProposal(p)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded"
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    Apply
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 2. Natural-Language Leave & Rule Intake */}
      {subTab === 'command' && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Natural-Language Leave & Rule Intake
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Describe a leave request, brand rule change, or public holiday in plain English. Preview the parsed database action before saving.
            </p>
          </div>

          <form onSubmit={handleParseCommand} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="e.g. Aarav Mehta is on planned leave from 2026-12-22 to 2026-12-23"
              className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <button
              type="submit"
              disabled={cmdLoading || !cmdInput.trim()}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              {cmdLoading ? 'Parsing...' : 'Parse Command'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Examples:</span>
            {EXAMPLE_COMMANDS.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setCmdInput(ex)}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-left"
              >
                {ex}
              </button>
            ))}
          </div>

          {cmdError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {cmdError}
            </div>
          )}

          {cmdAppliedMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{cmdAppliedMsg}</span>
            </div>
          )}

          {parsedCmd && (
            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-semibold text-slate-900">
                  Preview Action · {parsedCmd.action_type.replace('_', ' ')}
                </span>
                <span className="text-xs text-slate-500">{parsedCmd.confidence_note}</span>
              </div>
              <p className="text-xs text-slate-800">{parsedCmd.summary}</p>

              {parsedCmd.leave_payload && (
                <div className="text-xs font-mono bg-white border border-slate-200 rounded p-3 text-slate-700">
                  Employee: {parsedCmd.leave_payload.employee_name} | Dates:{' '}
                  {parsedCmd.leave_payload.start_date} → {parsedCmd.leave_payload.end_date} | Type:{' '}
                  {parsedCmd.leave_payload.leave_type}
                </div>
              )}
              {parsedCmd.rule_payload && (
                <div className="text-xs font-mono bg-white border border-slate-200 rounded p-3 text-slate-700">
                  Brand: {parsedCmd.rule_payload.brand_name} ({parsedCmd.rule_payload.process_code}) | Mode:{' '}
                  {parsedCmd.rule_payload.calendar_mode} | Min Staff: {parsedCmd.rule_payload.min_staff}
                </div>
              )}
              {parsedCmd.holiday_payload && (
                <div className="text-xs font-mono bg-white border border-slate-200 rounded p-3 text-slate-700">
                  Holiday: {parsedCmd.holiday_payload.date} — {parsedCmd.holiday_payload.name}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setParsedCmd(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100"
                >
                  Discard
                </button>
                {parsedCmd.action_type !== 'unsupported' && (
                  <button
                    type="button"
                    disabled={cmdLoading}
                    onClick={handleConfirmCommand}
                    className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
                  >
                    Confirm & Apply to Database
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. Pod Burnout & Workload Fairness Audit */}
      {subTab === 'fairness' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Pod Workload & Fairness Audit
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Detects long consecutive working streaks, uneven backup shifts, and repeated weekly-off preference overrides
              </p>
            </div>
            <button
              type="button"
              disabled={fairLoading}
              onClick={handleRunFairnessAudit}
              className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap"
            >
              {fairLoading ? 'Auditing...' : 'Run Fairness Audit'}
            </button>
          </div>

          <div className="p-5 space-y-5">
            {fairError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {fairError}
              </div>
            )}

            {!fairAudit && !fairLoading && !fairError && (
              <p className="text-xs text-slate-600">
                Click <span className="font-medium text-slate-900">Run Fairness Audit</span> to analyze workload distribution across all {bootstrap.employees.length} team members for {month}.
              </p>
            )}

            {fairAudit && (
              <div className="space-y-5">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-800 leading-relaxed">
                  {fairAudit.overall_assessment}
                </div>

                {fairAudit.flagged_risks.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {fairAudit.flagged_risks.map((risk, idx) => (
                      <div key={idx} className="border border-slate-200 rounded-md p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900">{risk.employee_name}</span>
                          <span
                            className={`font-medium ${
                              risk.risk_level === 'high' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {risk.pod_name} · {risk.risk_level === 'high' ? 'High Risk' : 'Moderate'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{risk.detail}</p>
                        <p className="text-xs text-blue-800 font-medium">{risk.recommendation}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-slate-900">
                      Workforce Distribution Breakdown ({filteredFairStats.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        value={fairSearch}
                        onChange={(e) => setFairSearch(e.target.value)}
                        placeholder="Search employee or pod..."
                        className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                      />
                      <select
                        aria-label="Filter workload audit by pod"
                        value={fairPodFilter}
                        onChange={(e) => setFairPodFilter(e.target.value)}
                        className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="ALL">All Pods</option>
                        {bootstrap.pods.map((p) => (
                          <option key={p.id} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Sort workload audit"
                        value={fairSortBy}
                        onChange={(e) =>
                          setFairSortBy(
                            e.target.value as
                              | 'streak_desc'
                              | 'overrides_desc'
                              | 'backup_desc'
                              | 'working_desc'
                              | 'name_asc'
                          )
                        }
                        className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        <option value="streak_desc">Sort: Max Streak</option>
                        <option value="overrides_desc">Sort: Pref Overrides</option>
                        <option value="backup_desc">Sort: Backup Shifts</option>
                        <option value="working_desc">Sort: Working Days</option>
                        <option value="name_asc">Sort: Name (A–Z)</option>
                      </select>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2.5 px-4 font-medium">Employee</th>
                        <th className="py-2.5 px-3 font-medium">Pod</th>
                        <th className="py-2.5 px-3 text-right font-medium">Working</th>
                        <th className="py-2.5 px-3 text-right font-medium">Backup</th>
                        <th className="py-2.5 px-3 text-right font-medium">Weekly Offs</th>
                        <th className="py-2.5 px-3 text-right font-medium">Max Streak</th>
                        <th className="py-2.5 px-3 text-right font-medium">Brands</th>
                        <th className="py-2.5 px-4 text-right font-medium">Pref Overrides</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedFairStats.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 px-4 text-center text-xs text-slate-500">
                            No employees match the active filter.
                          </td>
                        </tr>
                      ) : (
                        paginatedFairStats.map((st) => (
                        <tr key={st.employee_id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-medium text-slate-900">{st.name}</td>
                          <td className="py-2.5 px-3 text-slate-600">{st.pod_name}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{st.working_days}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{st.backup_days}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{st.weekly_offs}</td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                              st.max_consecutive_streak > 6 ? 'text-red-700' : 'text-slate-800'
                            }`}
                          >
                            {st.max_consecutive_streak}d
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {st.assigned_brands_count}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                            {st.pref_off_overrides}
                          </td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                  </div>
                  <PaginationBar
                    totalItems={filteredFairStats.length}
                    page={safeFairPage}
                    pageSize={fairPageSize}
                    pageSizeOptions={[10, 20, 40]}
                    onPageChange={setFairPage}
                    onPageSizeChange={setFairPageSize}
                    itemLabel="employees"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. Pre-Publish Pod Lead Handover Digest */}
      {subTab === 'handover' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Pre-Publish Pod Lead Handover Digest
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generates a ready-to-share operational briefing for a Pod Lead covering leaves, backups, holidays, and open sign-offs
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select pod for handover digest"
                value={handoverPodId}
                onChange={(e) => setHandoverPodId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">All Operational Pods</option>
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.lead_name || 'Lead'})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={handoverLoading}
                onClick={handleGenerateHandover}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {handoverLoading ? 'Generating...' : 'Generate Handover Digest'}
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {handoverError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {handoverError}
              </div>
            )}

            {!handover && !handoverLoading && !handoverError && (
              <p className="text-xs text-slate-600">
                Choose a Pod and click <span className="font-medium text-slate-900">Generate Handover Digest</span> to prepare a concise briefing before publishing the {month} roster.
              </p>
            )}

            {handover && (
              <div className="border border-slate-200 rounded-lg p-5 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="text-xs">
                    <span className="font-semibold text-slate-900">{handover.pod_name}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-600">Recipient: {handover.lead_name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyDigest}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100"
                  >
                    {copiedDigest ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedDigest ? 'Copied' : 'Copy Digest'}
                  </button>
                </div>
                <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {handover.digest}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. Leave-Impact "What-If" Simulator */}
      {subTab === 'whatif' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Leave-Impact &ldquo;What-If&rdquo; Simulator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Preview whether approving a hypothetical leave leaves single-resource brands uncovered or if teammates can absorb the load — before changing the database
            </p>
          </div>

          <div className="p-5 space-y-5">
            <form onSubmit={handleSimulateLeave} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
                <select
                  value={simEmpId}
                  onChange={(e) => setSimEmpId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  {bootstrap.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.pod_name})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                <input
                  type="date"
                  required
                  value={simStart}
                  onChange={(e) => setSimStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                <input
                  type="date"
                  required
                  value={simEnd}
                  onChange={(e) => setSimEnd(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={simLoading}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 whitespace-nowrap"
              >
                {simLoading ? 'Simulating...' : 'Simulate Impact'}
              </button>
            </form>

            {simError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {simError}
              </div>
            )}

            {simResult && (
              <div className="space-y-4 border-t border-slate-200 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {simResult.verdict === 'safe' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Safe to Approve — No Coverage Gaps
                      </span>
                    ) : simResult.verdict === 'caution' ? (
                      <span className="inline-flex items-center gap-1.5 text-amber-700">
                        <AlertTriangle className="w-4 h-4" />
                        Caution — Backup Cover Required
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-red-700">
                        <ShieldAlert className="w-4 h-4" />
                        Critical Risk — No Same-Pod Backup Found
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onCreateLeave({
                        employee_id: simResult.employee_id,
                        start_date: simResult.start_date,
                        end_date: simResult.end_date,
                        leave_type: 'planned_leave',
                        status: 'approved',
                        reason: 'Approved after What-If impact review',
                        month,
                      })
                    }
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                  >
                    Approve & Apply Leave
                  </button>
                </div>

                <p className="text-xs text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-4">
                  {simResult.ai_assessment}
                </p>

                {simResult.affected_slots.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                          <th className="py-2.5 px-4 font-medium">Date</th>
                          <th className="py-2.5 px-3 font-medium">Brand / Process</th>
                          <th className="py-2.5 px-3 text-right font-medium">Remaining / Req</th>
                          <th className="py-2.5 px-3 font-medium">Outcome</th>
                          <th className="py-2.5 px-4 font-medium">Available Pod Backups</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {simResult.affected_slots.map((slot, idx) => (
                          <tr key={idx}>
                            <td className="py-2.5 px-4 font-mono tabular-nums">{slot.date}</td>
                            <td className="py-2.5 px-3 font-medium text-slate-900">
                              {slot.brand_name}{' '}
                              <span className="font-mono text-slate-500 font-normal">
                                / {slot.process_code}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {slot.remaining_available}/{slot.required}
                            </td>
                            <td className="py-2.5 px-3">
                              {slot.status === 'covered_by_team' ? (
                                <span className="text-emerald-700 font-medium">Covered by team</span>
                              ) : (
                                <span className="text-red-700 font-medium">Gap created</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {slot.suggested_backups.length > 0
                                ? slot.suggested_backups.map((b) => b.employee_name).join(', ')
                                : slot.status === 'covered_by_team'
                                ? '—'
                                : 'None in same pod'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
