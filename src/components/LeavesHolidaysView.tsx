import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Trash2, RefreshCw } from 'lucide-react';
import type { BootstrapPayload, LeaveStatus, LeaveType } from '../types';
import { PaginationBar } from './PaginationBar';

interface LeavesHolidaysViewProps {
  bootstrap: BootstrapPayload;
  month: string;
  busy: boolean;
  onCreateLeave: (payload: {
    employee_id: number;
    start_date: string;
    end_date: string;
    leave_type: LeaveType;
    status: LeaveStatus;
    reason: string;
    month: string;
  }) => Promise<void>;
  onUpdateLeaveStatus: (id: number, status: LeaveStatus) => Promise<void>;
  onCreateHoliday: (payload: { date: string; name: string }) => Promise<void>;
  onDeleteHoliday: (id: number) => Promise<void>;
}

export const LeavesHolidaysView: React.FC<LeavesHolidaysViewProps> = ({
  bootstrap,
  month,
  busy,
  onCreateLeave,
  onUpdateLeaveStatus,
  onCreateHoliday,
  onDeleteHoliday,
}) => {
  const [empId, setEmpId] = useState<number>(bootstrap.employees[1]?.id ?? 1);
  const [startDate, setStartDate] = useState(`${month}-22`);
  const [endDate, setEndDate] = useState(`${month}-22`);
  const [leaveType, setLeaveType] = useState<LeaveType>('planned_leave');
  const [reason, setReason] = useState('');

  const [holDate, setHolDate] = useState(`${month}-26`);
  const [holName, setHolName] = useState('');

  const [leaveSearch, setLeaveSearch] = useState('');
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [leaveTypeFilter, setLeaveTypeFilter] = useState<'all' | LeaveType>('all');
  const [leaveSortBy, setLeaveSortBy] = useState<'date_desc' | 'date_asc' | 'name_asc'>('date_desc');
  const [leavePage, setLeavePage] = useState(1);
  const [leavePageSize, setLeavePageSize] = useState(8);

  useEffect(() => {
    setLeavePage(1);
  }, [leaveSearch, leaveStatusFilter, leaveTypeFilter, leaveSortBy]);

  const filteredLeaves = useMemo(() => {
    const list = bootstrap.leaves.filter((lv) => {
      if (leaveStatusFilter !== 'all' && lv.status !== leaveStatusFilter) return false;
      if (leaveTypeFilter !== 'all' && lv.leave_type !== leaveTypeFilter) return false;
      if (leaveSearch.trim()) {
        const q = leaveSearch.toLowerCase();
        const hay = `${lv.employee_name || ''} ${lv.pod_name || ''} ${lv.reason} ${lv.start_date} ${lv.end_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (leaveSortBy === 'date_asc') return a.start_date.localeCompare(b.start_date);
      if (leaveSortBy === 'name_asc') {
        return (a.employee_name || '').localeCompare(b.employee_name || '') || b.start_date.localeCompare(a.start_date);
      }
      return b.start_date.localeCompare(a.start_date);
    });
    return sorted;
  }, [bootstrap.leaves, leaveSearch, leaveStatusFilter, leaveTypeFilter, leaveSortBy]);

  const leaveTotalPages = Math.max(1, Math.ceil(filteredLeaves.length / leavePageSize));
  const safeLeavePage = Math.min(leavePage, leaveTotalPages);
  const paginatedLeaves = useMemo(() => {
    const startIdx = (safeLeavePage - 1) * leavePageSize;
    return filteredLeaves.slice(startIdx, startIdx + leavePageSize);
  }, [filteredLeaves, safeLeavePage, leavePageSize]);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateLeave({
      employee_id: empId,
      start_date: startDate,
      end_date: endDate,
      leave_type: leaveType,
      status: 'approved',
      reason: reason.trim() || 'Operational availability change',
      month,
    });
    setReason('');
  };

  // Scenario simulators demonstrating Section 3.F (Handling Changes)
  const triggerSingleResourceLeaveScenario = async () => {
    const tanvi = bootstrap.employees.find((e) => e.name.includes('Tanvi Kapoor')) || bootstrap.employees[2];
    if (!tanvi) return;
    await onCreateLeave({
      employee_id: tanvi.id,
      start_date: `${month}-17`,
      end_date: `${month}-17`,
      leave_type: 'planned_leave',
      status: 'approved',
      reason: 'Sudden sick leave (Single-resource brand Hearth & Loom)',
      month,
    });
  };

  const triggerMultiEmployeeLeaveScenario = async () => {
    const meera = bootstrap.employees.find((e) => e.name.includes('Meera Iyer')) || bootstrap.employees[1];
    if (!meera) return;
    await onCreateLeave({
      employee_id: meera.id,
      start_date: `${month}-19`,
      end_date: `${month}-19`,
      leave_type: 'comp_off',
      status: 'approved',
      reason: 'Approved comp-off (Lumina Skin CS — triggers pod backup evaluation)',
      month,
    });
  };

  return (
    <div className="space-y-6">
      {/* Live Change Impact Simulation Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Live Availability & Roster Change Handling
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Approving, cancelling, or adding a leave updates the monthly roster immediately and recalculates all brand coverage gaps without wiping manual edits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={triggerSingleResourceLeaveScenario}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Simulate Single-Resource Leave
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={triggerMultiEmployeeLeaveScenario}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Simulate Multi-Staff Brand Leave
            </button>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Log Leave / Comp-Off Form */}
        <form
          onSubmit={handleSubmitLeave}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 lg:col-span-1"
        >
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-semibold text-slate-900">Log Leave or Comp-Off</h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
            <select
              value={empId}
              onChange={(e) => setEmpId(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
            >
              {bootstrap.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.pod_name})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Absence Type</label>
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="planned_leave">Planned Leave (L)</option>
              <option value="comp_off">Approved Comp-Off (CO)</option>
              <option value="unavailable">Unplanned Unavailability (L)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Notes</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Medical leave or comp-off"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50"
          >
            Approve & Apply to Roster
          </button>
        </form>

        {/* Leaves Table */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden lg:col-span-2 flex flex-col justify-between">
          <div>
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Configured Leaves & Comp-Offs ({filteredLeaves.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={leaveSearch}
                onChange={(e) => setLeaveSearch(e.target.value)}
                placeholder="Search employee, reason, date..."
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              />
              <select
                aria-label="Filter leaves by status"
                value={leaveStatusFilter}
                onChange={(e) => setLeaveStatusFilter(e.target.value as 'all' | LeaveStatus)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <select
                aria-label="Filter leaves by type"
                value={leaveTypeFilter}
                onChange={(e) => setLeaveTypeFilter(e.target.value as 'all' | LeaveType)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="all">All Types</option>
                <option value="planned_leave">Planned Leave</option>
                <option value="comp_off">Comp-Off</option>
                <option value="unavailable">Unavailable</option>
              </select>
              <select
                aria-label="Sort leaves"
                value={leaveSortBy}
                onChange={(e) => setLeaveSortBy(e.target.value as 'date_desc' | 'date_asc' | 'name_asc')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
              >
                <option value="date_desc">Sort: Latest Date</option>
                <option value="date_asc">Sort: Earliest Date</option>
                <option value="name_asc">Sort: Employee (A–Z)</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Employee</th>
                  <th className="py-2.5 px-3 font-medium">Dates</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Reason</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedLeaves.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-xs text-slate-500">
                      No leave records match the active search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedLeaves.map((lv) => (
                  <tr key={lv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{lv.employee_name}</div>
                      <div className="text-[11px] text-slate-500">{lv.pod_name}</div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {lv.start_date === lv.end_date
                        ? lv.start_date
                        : `${lv.start_date} → ${lv.end_date}`}
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                      {lv.leave_type === 'comp_off' ? 'Comp-Off' : 'Planned Leave'}
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-xs">{lv.reason}</td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          lv.status === 'approved'
                            ? 'text-emerald-700'
                            : lv.status === 'cancelled'
                            ? 'text-slate-400'
                            : 'text-amber-700'
                        }`}
                      >
                        {lv.status === 'approved'
                          ? 'Approved'
                          : lv.status === 'cancelled'
                          ? 'Cancelled'
                          : 'Pending'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {lv.status === 'approved' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateLeaveStatus(lv.id, 'cancelled')}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                        >
                          Cancel Leave
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUpdateLeaveStatus(lv.id, 'approved')}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded"
                        >
                          Approve
                        </button>
                      )}
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          </div>
          <PaginationBar
            totalItems={filteredLeaves.length}
            page={safeLeavePage}
            pageSize={leavePageSize}
            pageSizeOptions={[8, 15, 30]}
            onPageChange={setLeavePage}
            onPageSizeChange={setLeavePageSize}
            itemLabel="leaves"
          />
        </div>
      </div>

      {/* Public Holidays Manager */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Public Holiday Calendar</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Brands marked 365 Days remain staffed on public holidays; others observe holiday closure.
            </p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!holName.trim()) return;
              await onCreateHoliday({ date: holDate, name: holName.trim() });
              setHolName('');
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="date"
              required
              value={holDate}
              onChange={(e) => setHolDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md font-mono"
            />
            <input
              required
              value={holName}
              onChange={(e) => setHolName(e.target.value)}
              placeholder="Holiday name..."
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md"
            >
              Add Holiday
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {bootstrap.holidays.map((h) => (
            <div
              key={h.id}
              className="flex items-center justify-between px-3.5 py-2.5 border border-slate-200 rounded-md text-xs"
            >
              <div>
                <span className="font-mono font-semibold text-slate-900">{h.date}</span>
                <span className="mx-2 text-slate-300">·</span>
                <span className="text-slate-700">{h.name}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDeleteHoliday(h.id)}
                className="text-slate-400 hover:text-red-600 p-1"
                aria-label={`Remove ${h.name}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
