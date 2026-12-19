import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BootstrapPayload } from '../types';
import { PaginationBar } from './PaginationBar';

interface TeamPodsViewProps {
  bootstrap: BootstrapPayload;
  busy: boolean;
  onCreateEmployee: (payload: {
    name: string;
    email: string;
    role: string;
    pod_id: number;
    preferred_weekly_off: number;
    shift_window: string;
    skills: string[];
  }) => Promise<void>;
  onDeleteEmployee: (id: number) => Promise<void>;
  onCreatePod: (payload: { name: string; description: string }) => Promise<void>;
  onCreateProcess: (payload: { code: string; name: string; description: string }) => Promise<void>;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const TeamPodsView: React.FC<TeamPodsViewProps> = ({
  bootstrap,
  busy,
  onCreateEmployee,
  onDeleteEmployee,
  onCreatePod,
  onCreateProcess,
}) => {
  const [podFilter, setPodFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<'all' | 'pod_lead' | 'specialist'>('all');
  const [skillFilter, setSkillFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'pod_role' | 'name_asc' | 'name_desc' | 'accounts_desc'>('pod_role');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [showAddEmp, setShowAddEmp] = useState(false);

  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empRole, setEmpRole] = useState<'specialist' | 'pod_lead'>('specialist');
  const [empPodId, setEmpPodId] = useState<number>(bootstrap.pods[0]?.id ?? 1);
  const [empPrefOff, setEmpPrefOff] = useState<number>(0);
  const [empShift, setEmpShift] = useState('09:30-18:30');
  const [empSkills, setEmpSkills] = useState<string[]>(['CS', 'ACC']);

  const [newPodName, setNewPodName] = useState('');
  const [newPodDesc, setNewPodDesc] = useState('');
  const [newProcCode, setNewProcCode] = useState('');
  const [newProcName, setNewProcName] = useState('');

  useEffect(() => {
    setPage(1);
  }, [podFilter, roleFilter, skillFilter, sortBy, search]);

  const empAssigns = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const a of bootstrap.assignments) {
      if (!map.has(a.employee_id)) map.set(a.employee_id, []);
      map.get(a.employee_id)!.push(`${a.brand_name} (${a.process_code})`);
    }
    return map;
  }, [bootstrap.assignments]);

  const filteredEmployees = useMemo(() => {
    const list = bootstrap.employees.filter((e) => {
      if (podFilter !== 'ALL' && e.pod_id !== Number(podFilter)) return false;
      if (roleFilter === 'pod_lead' && e.role !== 'pod_lead') return false;
      if (roleFilter === 'specialist' && e.role === 'pod_lead') return false;
      if (skillFilter !== 'ALL' && !e.skills.includes(skillFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const assigns = (empAssigns.get(e.id) || []).join(' ').toLowerCase();
        const skills = e.skills.join(' ').toLowerCase();
        if (
          !e.name.toLowerCase().includes(q) &&
          !e.email.toLowerCase().includes(q) &&
          !(e.pod_name || '').toLowerCase().includes(q) &&
          !skills.includes(q) &&
          !assigns.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (sortBy === 'accounts_desc') {
        const aa = empAssigns.get(a.id)?.length ?? 0;
        const ab = empAssigns.get(b.id)?.length ?? 0;
        return ab - aa || a.name.localeCompare(b.name);
      }
      const podCmp = (a.pod_name || '').localeCompare(b.pod_name || '');
      if (podCmp !== 0) return podCmp;
      if (a.role !== b.role) return a.role === 'pod_lead' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [bootstrap.employees, podFilter, roleFilter, skillFilter, sortBy, search, empAssigns]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedEmployees = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredEmployees.slice(startIdx, startIdx + pageSize);
  }, [filteredEmployees, safePage, pageSize]);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empName.trim() || !empEmail.trim()) return;
    await onCreateEmployee({
      name: empName.trim(),
      email: empEmail.trim(),
      role: empRole,
      pod_id: empPodId,
      preferred_weekly_off: empPrefOff,
      shift_window: empShift,
      skills: empSkills.length > 0 ? empSkills : ['CS'],
    });
    setEmpName('');
    setEmpEmail('');
    setShowAddEmp(false);
  };

  const toggleSkill = (code: string) => {
    setEmpSkills((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  return (
    <div className="space-y-6">
      {/* Pod Cards Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {bootstrap.pods.map((pod) => (
          <div key={pod.id} className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{pod.name}</h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {pod.member_count ?? 0} members
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">{pod.description}</p>
            <p className="text-xs text-slate-700 mt-3">
              <span className="text-slate-500">Pod Lead:</span> {pod.lead_name || 'Unassigned'}
            </p>
          </div>
        ))}
      </div>

      {/* Add Pod & Add Process Compact Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newPodName.trim()) return;
            await onCreatePod({ name: newPodName.trim(), description: newPodDesc.trim() });
            setNewPodName('');
            setNewPodDesc('');
          }}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-2"
        >
          <div className="flex-1 min-w-[140px]">
            <label className="block text-xs font-medium text-slate-700 mb-1">New Pod Name</label>
            <input
              value={newPodName}
              onChange={(e) => setNewPodName(e.target.value)}
              placeholder="e.g. Echo Pod"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-medium text-slate-700 mb-1">Scope</label>
            <input
              value={newPodDesc}
              onChange={(e) => setNewPodDesc(e.target.value)}
              placeholder="Account vertical"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
          >
            Add Pod
          </button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newProcCode.trim() || !newProcName.trim()) return;
            await onCreateProcess({
              code: newProcCode.trim(),
              name: newProcName.trim(),
              description: '',
            });
            setNewProcCode('');
            setNewProcName('');
          }}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-2"
        >
          <div className="w-24">
            <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
            <input
              value={newProcCode}
              onChange={(e) => setNewProcCode(e.target.value)}
              placeholder="VIP"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md font-mono uppercase"
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-medium text-slate-700 mb-1">New Process Name</label>
            <input
              value={newProcName}
              onChange={(e) => setNewProcName(e.target.value)}
              placeholder="e.g. VIP Concierge"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
          >
            Add Process
          </button>
        </form>
      </div>

      {/* Employee Directory Controls */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Team Directory ({filteredEmployees.length})
            </h2>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, skill, brand..."
              className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            />
            <select
              aria-label="Filter employees by pod"
              value={podFilter}
              onChange={(e) => setPodFilter(e.target.value)}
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
              aria-label="Filter employees by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | 'pod_lead' | 'specialist')}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="all">All Roles</option>
              <option value="pod_lead">Pod Leads</option>
              <option value="specialist">Specialists</option>
            </select>
            <select
              aria-label="Filter employees by certified skill"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="ALL">All Skills</option>
              {bootstrap.processes.map((pr) => (
                <option key={pr.id} value={pr.code}>
                  Skill: {pr.code}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort team directory"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'pod_role' | 'name_asc' | 'name_desc' | 'accounts_desc')
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="pod_role">Sort: Pod & Role</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
              <option value="name_desc">Sort: Name (Z–A)</option>
              <option value="accounts_desc">Sort: Assigned Accounts</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowAddEmp((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Employee
          </button>
        </div>

        {showAddEmp && (
          <form
            onSubmit={handleAddEmployee}
            className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                required
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                placeholder="Full Name"
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
              <input
                required
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
                placeholder="Email address"
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
              <select
                value={empPodId}
                onChange={(e) => setEmpPodId(Number(e.target.value))}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                {bootstrap.pods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={empPrefOff}
                onChange={(e) => setEmpPrefOff(Number(e.target.value))}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                {WEEKDAYS.map((w, i) => (
                  <option key={w} value={i}>
                    Preferred Off: {w}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <select
                  value={empRole}
                  onChange={(e) => setEmpRole(e.target.value as 'specialist' | 'pod_lead')}
                  className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="specialist">Specialist</option>
                  <option value="pod_lead">Pod Lead</option>
                </select>
                <input
                  value={empShift}
                  onChange={(e) => setEmpShift(e.target.value)}
                  placeholder="09:30-18:30"
                  className="w-24 px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white font-mono"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-medium text-slate-700">Certified Processes:</span>
                {bootstrap.processes.map((pr) => (
                  <label key={pr.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empSkills.includes(pr.code)}
                      onChange={() => toggleSkill(pr.code)}
                    />
                    <span className="font-mono">{pr.code}</span>
                  </label>
                ))}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
              >
                Save Employee
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-2.5 px-5 font-medium">Name & Email</th>
                <th className="py-2.5 px-3 font-medium">Pod & Role</th>
                <th className="py-2.5 px-3 font-medium">Shift</th>
                <th className="py-2.5 px-3 font-medium">Pref. Weekly Off</th>
                <th className="py-2.5 px-3 font-medium">Skills</th>
                <th className="py-2.5 px-3 font-medium">Assigned Accounts</th>
                <th className="py-2.5 px-5 text-right font-medium">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-xs text-slate-500">
                    No employees match the active search or filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp) => {
                const assigns = empAssigns.get(emp.id) || [];
                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5">
                      <div className="font-medium text-slate-900">{emp.name}</div>
                      <div className="text-[11px] text-slate-500">{emp.email}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                      {emp.pod_name} · {emp.role === 'pod_lead' ? 'Pod Lead' : 'Specialist'}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {emp.shift_window}
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                      {WEEKDAYS[emp.preferred_weekly_off]}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                      {emp.skills.join(', ')}
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-xs">
                      {assigns.length > 0 ? assigns.join(', ') : 'Float / Escalation Pool'}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        disabled={busy || emp.role === 'pod_lead'}
                        onClick={() => onDeleteEmployee(emp.id)}
                        title={emp.role === 'pod_lead' ? 'Pod leads cannot be deleted directly' : 'Remove employee'}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-30 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filteredEmployees.length}
          page={safePage}
          pageSize={pageSize}
          pageSizeOptions={[10, 12, 20, 50]}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="employees"
        />
      </div>
    </div>
  );
};
