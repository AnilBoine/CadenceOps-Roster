import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Save } from 'lucide-react';
import type { BootstrapPayload, CalendarMode } from '../types';
import { PaginationBar } from './PaginationBar';

interface BrandsRulesViewProps {
  bootstrap: BootstrapPayload;
  busy: boolean;
  onCreateBrand: (payload: {
    name: string;
    pod_id: number;
    tier: string;
    notes?: string;
    process_id?: number;
    calendar_mode?: CalendarMode;
    min_staff?: number;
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
  onUpsertRule: (payload: {
    brand_id: number;
    process_id: number;
    calendar_mode: CalendarMode;
    min_staff: number;
    peak_days: number[];
    peak_min_staff: number;
  }) => Promise<void>;
  onCreateAssignment: (payload: {
    employee_id: number;
    brand_id: number;
    process_id: number;
  }) => Promise<void>;
  onDeleteAssignment: (id: number) => Promise<void>;
}

const MODE_LABELS: Record<CalendarMode, string> = {
  '365_days': '365 Days (Incl. Sun & Holidays)',
  except_public_holidays: 'Daily Excl. Public Holidays',
  sundays_and_holidays_off: 'Sundays & Public Holidays Off',
};

export const BrandsRulesView: React.FC<BrandsRulesViewProps> = ({
  bootstrap,
  busy,
  onCreateBrand,
  onUpdateRule,
  onUpsertRule,
  onCreateAssignment,
  onDeleteAssignment,
}) => {
  const [search, setSearch] = useState('');
  const [podFilter, setPodFilter] = useState<string>('ALL');
  const [staffModelFilter, setStaffModelFilter] = useState<'all' | 'single' | 'multi'>('all');
  const [modeFilter, setModeFilter] = useState<'all' | CalendarMode>('all');
  const [sortBy, setSortBy] = useState<'name_asc' | 'name_desc' | 'pod' | 'rules_desc'>('name_asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);

  // New brand form
  const [showAddBrand, setShowAddBrand] = useState(false);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandPod, setNewBrandPod] = useState<number>(bootstrap.pods[0]?.id ?? 1);
  const [newBrandTier, setNewBrandTier] = useState<'Standard' | 'Growth' | 'Enterprise'>('Standard');
  const [newBrandProcess, setNewBrandProcess] = useState<number>(bootstrap.processes[0]?.id ?? 1);
  const [newBrandMode, setNewBrandMode] = useState<CalendarMode>('sundays_and_holidays_off');

  // New assignment inline per brand
  const [assignBrandId, setAssignBrandId] = useState<number>(bootstrap.brands[0]?.id ?? 1);
  const [assignEmpId, setAssignEmpId] = useState<number>(bootstrap.employees[0]?.id ?? 1);
  const [assignProcId, setAssignProcId] = useState<number>(bootstrap.processes[0]?.id ?? 1);

  // Add process rule to existing brand
  const [ruleBrandId, setRuleBrandId] = useState<number>(bootstrap.brands[0]?.id ?? 1);
  const [ruleProcId, setRuleProcId] = useState<number>(bootstrap.processes[0]?.id ?? 1);
  const [ruleMode, setRuleMode] = useState<CalendarMode>('except_public_holidays');
  const [ruleMinStaff, setRuleMinStaff] = useState<number>(1);

  // Local edits for rule rows
  const [draftRules, setDraftRules] = useState<
    Record<number, { calendar_mode: CalendarMode; min_staff: number; peak_min_staff: number }>
  >({});

  useEffect(() => {
    setPage(1);
  }, [search, podFilter, staffModelFilter, modeFilter, sortBy]);

  const brandMetaMap = useMemo(() => {
    const map = new Map<
      number,
      { rulesCount: number; uniqueEmpCount: number; modes: Set<CalendarMode>; empNames: string }
    >();
    for (const b of bootstrap.brands) {
      map.set(b.id, { rulesCount: 0, uniqueEmpCount: 0, modes: new Set(), empNames: '' });
    }
    for (const r of bootstrap.rules) {
      const m = map.get(r.brand_id);
      if (m) {
        m.rulesCount += 1;
        m.modes.add(r.calendar_mode);
      }
    }
    const empSets = new Map<number, Set<number>>();
    const empNameLists = new Map<number, string[]>();
    for (const a of bootstrap.assignments) {
      if (!empSets.has(a.brand_id)) empSets.set(a.brand_id, new Set());
      empSets.get(a.brand_id)!.add(a.employee_id);
      if (!empNameLists.has(a.brand_id)) empNameLists.set(a.brand_id, []);
      if (a.employee_name) empNameLists.get(a.brand_id)!.push(a.employee_name);
    }
    for (const [bid, m] of map.entries()) {
      m.uniqueEmpCount = empSets.get(bid)?.size ?? 0;
      m.empNames = (empNameLists.get(bid) || []).join(' ').toLowerCase();
    }
    return map;
  }, [bootstrap.brands, bootstrap.rules, bootstrap.assignments]);

  const filteredBrands = useMemo(() => {
    const list = bootstrap.brands.filter((b) => {
      if (podFilter !== 'ALL' && b.pod_id !== Number(podFilter)) return false;
      const meta = brandMetaMap.get(b.id);
      if (staffModelFilter === 'single' && (meta?.uniqueEmpCount ?? 0) > 1) return false;
      if (staffModelFilter === 'multi' && (meta?.uniqueEmpCount ?? 0) <= 1) return false;
      if (modeFilter !== 'all' && !meta?.modes.has(modeFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${b.name} ${b.pod_name || ''} ${b.tier} ${meta?.empNames || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (sortBy === 'pod') {
        return (a.pod_name || '').localeCompare(b.pod_name || '') || a.name.localeCompare(b.name);
      }
      if (sortBy === 'rules_desc') {
        const ra = brandMetaMap.get(a.id)?.rulesCount ?? 0;
        const rb = brandMetaMap.get(b.id)?.rulesCount ?? 0;
        return rb - ra || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [bootstrap.brands, brandMetaMap, podFilter, staffModelFilter, modeFilter, sortBy, search]);

  const totalPages = Math.max(1, Math.ceil(filteredBrands.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedBrands = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredBrands.slice(startIdx, startIdx + pageSize);
  }, [filteredBrands, safePage, pageSize]);

  const handleAddBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBrandName.trim()) return;
    await onCreateBrand({
      name: newBrandName.trim(),
      pod_id: newBrandPod,
      tier: newBrandTier,
      process_id: newBrandProcess,
      calendar_mode: newBrandMode,
      min_staff: 1,
    });
    setNewBrandName('');
    setShowAddBrand(false);
  };

  const handleAddAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateAssignment({
      employee_id: assignEmpId,
      brand_id: assignBrandId,
      process_id: assignProcId,
    });
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpsertRule({
      brand_id: ruleBrandId,
      process_id: ruleProcId,
      calendar_mode: ruleMode,
      min_staff: ruleMinStaff,
      peak_days: [],
      peak_min_staff: ruleMinStaff,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brand, pod, or specialist..."
            className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400"
          />
          <select
            aria-label="Filter by pod"
            value={podFilter}
            onChange={(e) => setPodFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
          >
            <option value="ALL">All Pods ({bootstrap.brands.length} brands)</option>
            {bootstrap.pods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by staffing model"
            value={staffModelFilter}
            onChange={(e) => setStaffModelFilter(e.target.value as 'all' | 'single' | 'multi')}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
          >
            <option value="all">All Staffing Models</option>
            <option value="single">Single-Resource Only</option>
            <option value="multi">Multi-Employee Only</option>
          </select>
          <select
            aria-label="Filter by calendar rule"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'all' | CalendarMode)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
          >
            <option value="all">All Calendar Rules</option>
            <option value="365_days">365 Days</option>
            <option value="except_public_holidays">Excl. Public Holidays</option>
            <option value="sundays_and_holidays_off">Sundays & Holidays Off</option>
          </select>
          <select
            aria-label="Sort brands"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name_asc' | 'name_desc' | 'pod' | 'rules_desc')}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
          >
            <option value="name_asc">Sort: Name (A–Z)</option>
            <option value="name_desc">Sort: Name (Z–A)</option>
            <option value="pod">Sort: Pod Name</option>
            <option value="rules_desc">Sort: Process Rules</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowAddBrand((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Brand
        </button>
      </div>

      {/* Add Brand Drawer */}
      {showAddBrand && (
        <form
          onSubmit={handleAddBrand}
          className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Brand Name</label>
            <input
              required
              value={newBrandName}
              onChange={(e) => setNewBrandName(e.target.value)}
              placeholder="e.g. Solstice Skincare"
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Pod</label>
            <select
              value={newBrandPod}
              onChange={(e) => setNewBrandPod(Number(e.target.value))}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.pods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Primary Process</label>
            <select
              value={newBrandProcess}
              onChange={(e) => setNewBrandProcess(Number(e.target.value))}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.processes.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.code} — {pr.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Calendar Rule</label>
            <select
              value={newBrandMode}
              onChange={(e) => setNewBrandMode(e.target.value as CalendarMode)}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="sundays_and_holidays_off">Sun & Holidays Off</option>
              <option value="except_public_holidays">Excl. Public Holidays</option>
              <option value="365_days">365 Days</option>
            </select>
          </div>
          <div className="flex gap-2">
            <select
              aria-label="Brand tier"
              value={newBrandTier}
              onChange={(e) => setNewBrandTier(e.target.value as 'Standard' | 'Growth' | 'Enterprise')}
              className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="Standard">Standard</option>
              <option value="Growth">Growth</option>
              <option value="Enterprise">Enterprise</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
            >
              Create
            </button>
          </div>
        </form>
      )}

      {/* Quick Allocation & Rule Assignment Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleAddAssignment}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <h3 className="text-xs font-semibold text-slate-900">Assign Employee to Brand Process</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              aria-label="Employee to assign"
              value={assignEmpId}
              onChange={(e) => setAssignEmpId(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.pod_name})
                </option>
              ))}
            </select>
            <select
              aria-label="Target brand"
              value={assignBrandId}
              onChange={(e) => setAssignBrandId(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Target process"
              value={assignProcId}
              onChange={(e) => setAssignProcId(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.processes.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.code}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              Assign Resource
            </button>
          </div>
        </form>

        <form
          onSubmit={handleAddRule}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <h3 className="text-xs font-semibold text-slate-900">Add Process Coverage Rule to Brand</h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <select
              aria-label="Rule brand"
              value={ruleBrandId}
              onChange={(e) => setRuleBrandId(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Rule process"
              value={ruleProcId}
              onChange={(e) => setRuleProcId(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.processes.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.code}
                </option>
              ))}
            </select>
            <select
              aria-label="Rule calendar mode"
              value={ruleMode}
              onChange={(e) => setRuleMode(e.target.value as CalendarMode)}
              className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="sundays_and_holidays_off">Sun & Holidays Off</option>
              <option value="except_public_holidays">Excl. Public Holidays</option>
              <option value="365_days">365 Days</option>
            </select>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                max={10}
                value={ruleMinStaff}
                onChange={(e) => setRuleMinStaff(Number(e.target.value))}
                className="w-12 px-2 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
                title="Minimum staff"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex-1 px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                Save Rule
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Brands & Rules Directory */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {paginatedBrands.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No brands match the active search or filter criteria.
          </div>
        ) : (
        <div className="divide-y divide-slate-200">
        {paginatedBrands.map((brand) => {
          const brandRules = bootstrap.rules.filter((r) => r.brand_id === brand.id);
          const brandAssigns = bootstrap.assignments.filter((a) => a.brand_id === brand.id);
          const uniqueEmpIds = new Set(brandAssigns.map((a) => a.employee_id));

          return (
            <div key={brand.id} className="p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{brand.name}</h3>
                    <span className="text-xs text-slate-500">
                      {brand.pod_name} · {brand.tier} ·{' '}
                      {uniqueEmpIds.size <= 1
                        ? 'Single-Resource Model'
                        : `${uniqueEmpIds.size}-Employee Shared Model`}
                    </span>
                  </div>
                  {brand.notes && <p className="text-xs text-slate-500 mt-0.5">{brand.notes}</p>}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-medium">Process</th>
                      <th className="py-2 px-3 font-medium">Operating Calendar Rule</th>
                      <th className="py-2 px-3 font-medium">Min Staff</th>
                      <th className="py-2 px-3 font-medium">Peak Staff</th>
                      <th className="py-2 px-3 font-medium">Assigned Specialists</th>
                      <th className="py-2 pl-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {brandRules.map((rule) => {
                      const draft = draftRules[rule.id] || {
                        calendar_mode: rule.calendar_mode,
                        min_staff: rule.min_staff,
                        peak_min_staff: rule.peak_min_staff,
                      };
                      const procAssigns = brandAssigns.filter(
                        (a) => a.process_id === rule.process_id
                      );
                      const dirty =
                        draft.calendar_mode !== rule.calendar_mode ||
                        draft.min_staff !== rule.min_staff ||
                        draft.peak_min_staff !== rule.peak_min_staff;

                      return (
                        <tr key={rule.id}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900 whitespace-nowrap">
                            <span className="font-mono text-slate-700">{rule.process_code}</span>{' '}
                            <span className="text-slate-500 font-normal">· {rule.process_name}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              aria-label={`Calendar rule for ${brand.name} ${rule.process_code}`}
                              value={draft.calendar_mode}
                              onChange={(e) =>
                                setDraftRules((prev) => ({
                                  ...prev,
                                  [rule.id]: {
                                    ...draft,
                                    calendar_mode: e.target.value as CalendarMode,
                                  },
                                }))
                              }
                              className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white text-slate-800"
                            >
                              {Object.entries(MODE_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={draft.min_staff}
                              onChange={(e) =>
                                setDraftRules((prev) => ({
                                  ...prev,
                                  [rule.id]: { ...draft, min_staff: Number(e.target.value) },
                                }))
                              }
                              className="w-14 px-2 py-1 text-xs border border-slate-200 rounded font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={10}
                                value={draft.peak_min_staff}
                                onChange={(e) =>
                                  setDraftRules((prev) => ({
                                    ...prev,
                                    [rule.id]: {
                                      ...draft,
                                      peak_min_staff: Number(e.target.value),
                                    },
                                  }))
                                }
                                className="w-14 px-2 py-1 text-xs border border-slate-200 rounded font-mono tabular-nums"
                              />
                              {rule.peak_days.length > 0 && (
                                <span className="text-[11px] text-slate-500">
                                  ({rule.peak_days.map((d) => ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][d]).join('/')})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-2">
                              {procAssigns.length === 0 ? (
                                <span className="text-red-600 font-medium">Unassigned</span>
                              ) : (
                                procAssigns.map((a) => (
                                  <span
                                    key={a.id}
                                    className="inline-flex items-center gap-1 text-slate-800 bg-slate-100 px-2 py-0.5 rounded"
                                  >
                                    {a.employee_name}
                                    <button
                                      type="button"
                                      onClick={() => onDeleteAssignment(a.id)}
                                      title={`Remove ${a.employee_name}`}
                                      className="text-slate-400 hover:text-red-600"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <button
                              type="button"
                              disabled={!dirty || busy}
                              onClick={() =>
                                onUpdateRule(rule.id, {
                                  calendar_mode: draft.calendar_mode,
                                  min_staff: draft.min_staff,
                                  peak_days: rule.peak_days,
                                  peak_min_staff: draft.peak_min_staff,
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                                dirty
                                  ? 'bg-blue-700 text-white hover:bg-blue-800'
                                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              <Save className="w-3 h-3" />
                              Save
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
        </div>
        )}
        <PaginationBar
          totalItems={filteredBrands.length}
          page={safePage}
          pageSize={pageSize}
          pageSizeOptions={[6, 8, 12, 20]}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="brands"
        />
      </div>
    </div>
  );
};
